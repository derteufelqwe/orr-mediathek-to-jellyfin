/** The download queue: scheduling, state changes, persistence and notifications. */
import type { Batch, Job, QueueSnapshot } from '../../shared/types.ts';
import { moveUnit } from '../../shared/units.ts';
import { AppError, errorMessage } from '../errors.ts';
import type { Library } from '../library.ts';
import { upgradeItem } from '../migrate.ts';
import type { TransferProgress } from './ranged.ts';
import type { JobRunner } from './runner.ts';
import type { JsonStore } from './store.ts';

export interface QueueState {
	jobs: Job[];
	batches: Batch[];
}

export interface QueueDependencies {
	runner: JobRunner;
	library: Library;
	store: JsonStore<QueueState>;
	maxParallel: number;
	/** Called when nothing is left to run and at least one video was saved */
	onFinished?: () => Promise<void>;
}

/** What a caller provides; the queue owns the remaining fields. */
export type NewJob = Pick<
	Job,
	'item' | 'target' | 'options' | 'metadata' | 'series' | 'overwrite' | 'batchId'
>;

const NOTIFY_INTERVAL_MS = 500;
const SAVE_DELAY_MS = 1000;
const SPEED_WINDOW_MS = 1000;
const MAX_FINISHED_JOBS = 100;

interface Run {
	controller: AbortController;
	finished: Promise<void>;
}

const isPending = (job: Job) =>
	job.state === 'queued' || job.state === 'active' || job.state === 'paused';

export class DownloadQueue {
	readonly #dependencies: QueueDependencies;
	readonly #runs = new Map<string, Run>();
	readonly #listeners = new Set<(snapshot: QueueSnapshot) => void>();
	#jobs: Job[] = [];
	#batches: Batch[] = [];
	#notifyTimer: NodeJS.Timeout | null = null;
	#saveTimer: NodeJS.Timeout | null = null;
	#stopped = false;
	/** A video was saved since the last onFinished */
	#saved = false;

	constructor(dependencies: QueueDependencies) {
		this.#dependencies = dependencies;
	}

	/** Restores the saved queue. Downloads interrupted by a restart are queued again. */
	async load(): Promise<void> {
		const state = await this.#dependencies.store.load();
		this.#batches = state?.batches ?? [];
		this.#jobs = (state?.jobs ?? []).map((job) => ({
			...job,
			item: upgradeItem(job.item),
			state: job.state === 'active' ? 'queued' : job.state,
			progress: job.state === 'active' && !job.resumable ? 0 : job.progress,
			bytesPerSecond: 0
		}));
		this.#schedule();
	}

	snapshot(): QueueSnapshot {
		return {
			jobs: this.#jobs.map((job) => ({ ...job })),
			batches: [...this.#batches],
			library: this.#dependencies.library.existingIds()
		};
	}

	pendingItemIds(): Set<string> {
		return new Set(this.#jobs.filter(isPending).map((job) => job.item.id));
	}

	subscribe(listener: (snapshot: QueueSnapshot) => void): () => void {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	add(jobs: NewJob[], batch: Batch | null = null): void {
		const pending = this.#jobs.filter(isPending);
		const targets = new Set(pending.map((job) => job.target.toLowerCase()));
		const items = this.pendingItemIds();
		for (const job of jobs) {
			if (items.has(job.item.id)) {
				throw new AppError(`„${job.item.title}“ ist schon in der Warteschlange.`, 409);
			}
			if (targets.has(job.target.toLowerCase())) {
				throw new AppError(`Ein anderer Download schreibt schon nach ${job.target}.`, 409);
			}
			items.add(job.item.id);
			targets.add(job.target.toLowerCase());
		}

		// New jobs replace older finished or failed entries for the same title
		const ids = new Set(jobs.map((job) => job.item.id));
		const replaced = this.#jobs.filter((job) => !isPending(job) && ids.has(job.item.id));
		this.#jobs = this.#jobs.filter((job) => !replaced.includes(job));
		for (const old of replaced) {
			// A part file at the same target is left for the new job to continue
			if (old.state === 'failed' && !targets.has(old.target.toLowerCase())) this.#discard(old);
		}
		if (batch) this.#batches.push(batch);
		this.#jobs.push(
			...jobs.map((job): Job => ({
				...job,
				id: crypto.randomUUID(),
				state: 'queued',
				progress: 0,
				downloadedBytes: 0,
				totalBytes: null,
				bytesPerSecond: 0,
				resolvedQuality: null,
				resumable: false,
				error: null,
				warning: null
			}))
		);
		this.#schedule();
		this.#changed();
	}

	pause(id: string): void {
		const job = this.#find(id);
		if (job.state !== 'active' && job.state !== 'queued') return;
		job.state = 'paused';
		job.bytesPerSecond = 0;
		if (!job.resumable) this.#resetProgress(job);
		this.#runs.get(id)?.controller.abort();
		this.#schedule();
		this.#changed();
	}

	resume(id: string): void {
		const job = this.#find(id);
		if (job.state !== 'paused') return;
		job.state = 'queued';
		this.#schedule();
		this.#changed();
	}

	retry(id: string): void {
		const job = this.#find(id);
		if (job.state !== 'failed') return;
		job.state = 'queued';
		job.error = null;
		if (!job.resumable) this.#resetProgress(job);
		this.#schedule();
		this.#changed();
	}

	remove(id: string): void {
		const job = this.#find(id);
		this.#jobs = this.#jobs.filter((candidate) => candidate !== job);
		const run = this.#runs.get(id);
		run?.controller.abort();
		if (job.state !== 'done') this.#discard(job, run?.finished);
		this.#pruneBatches();
		this.#schedule();
		this.#changed();
	}

	reorder(from: string, to: string): void {
		this.#jobs = moveUnit(this.#jobs, from, to);
		this.#changed();
	}

	/** Stops all downloads and saves the queue, so they continue after a restart. */
	async shutdown(): Promise<void> {
		this.#stopped = true;
		const runs = [...this.#runs.values()];
		runs.forEach((run) => run.controller.abort());
		await Promise.allSettled(runs.map((run) => run.finished));
		if (this.#saveTimer) clearTimeout(this.#saveTimer);
		if (this.#notifyTimer) clearTimeout(this.#notifyTimer);
		await this.#save();
	}

	#find(id: string): Job {
		const job = this.#jobs.find((candidate) => candidate.id === id);
		if (!job) throw new AppError('Diesen Download gibt es nicht mehr.', 404);
		return job;
	}

	#resetProgress(job: Job): void {
		job.progress = 0;
		job.downloadedBytes = 0;
	}

	/** Deletes a job's part file, once its download has let go of it. */
	#discard(job: Job, stopped: Promise<void> = Promise.resolve()): void {
		void stopped
			.then(async () => {
				const target = job.target.toLowerCase();
				const shared = this.#jobs.some(
					(other) => isPending(other) && other.target.toLowerCase() === target
				);
				if (!shared) await this.#dependencies.runner.discard(job);
			})
			.catch((error) => console.error('Cannot remove partial download:', error));
	}

	#schedule(): void {
		if (this.#stopped) return;
		let active = this.#jobs.filter((job) => job.state === 'active').length;
		for (const job of this.#jobs) {
			if (active >= this.#dependencies.maxParallel) break;
			// A job that was just paused may still be shutting down
			if (job.state !== 'queued' || this.#runs.has(job.id)) continue;
			active++;
			this.#start(job);
		}
	}

	#start(job: Job): void {
		const controller = new AbortController();
		job.state = 'active';
		job.error = null;
		job.warning = null;

		let sample = { time: Date.now(), bytes: job.downloadedBytes };
		let measured = false;
		const onProgress = (progress: TransferProgress) => {
			if (controller.signal.aborted) return;
			const now = Date.now();
			if (!measured) {
				sample = { time: now, bytes: progress.downloadedBytes };
				measured = true;
			} else if (now - sample.time >= SPEED_WINDOW_MS) {
				const delta = Math.max(0, progress.downloadedBytes - sample.bytes);
				job.bytesPerSecond = Math.round((delta * 1000) / (now - sample.time));
				sample = { time: now, bytes: progress.downloadedBytes };
			}
			job.progress = progress.fraction;
			job.downloadedBytes = progress.downloadedBytes;
			job.totalBytes = progress.totalBytes;
			job.resumable = progress.resumable;
			this.#progressed();
		};

		const finished = this.#dependencies.runner
			.run(job, controller.signal, onProgress)
			.then(async (result) => {
				// The video is in place, even if a pause or shutdown came in meanwhile
				await this.#dependencies.library.record(job.item.id, result.target);
				this.#saved = true;
				Object.assign(job, {
					state: 'done',
					progress: 1,
					bytesPerSecond: 0,
					target: result.target,
					resolvedQuality: result.resolvedQuality,
					warning: result.warning
				});
				this.#pruneFinished();
			})
			.catch((error) => {
				// Pause, removal and shutdown have already set the state they want
				if (controller.signal.aborted) return;
				console.error(`Download of ${job.item.id} failed:`, error);
				job.state = 'failed';
				job.bytesPerSecond = 0;
				job.error = errorMessage(error);
			})
			.finally(() => {
				this.#runs.delete(job.id);
				this.#schedule();
				this.#changed();
				this.#reportFinished();
			});

		this.#runs.set(job.id, { controller, finished });
	}

	/** A whole season is reported once, not episode by episode. */
	#reportFinished(): void {
		if (!this.#saved || this.#runs.size || this.#stopped) return;
		this.#saved = false;
		this.#dependencies
			.onFinished?.()
			.catch((error) => console.error('Cannot report finished downloads:', error));
	}

	#pruneFinished(): void {
		const finished = this.#jobs.filter((job) => job.state === 'done');
		const surplus = new Set(finished.slice(0, -MAX_FINISHED_JOBS));
		if (surplus.size) this.#jobs = this.#jobs.filter((job) => !surplus.has(job));
		this.#pruneBatches();
	}

	#pruneBatches(): void {
		const used = new Set(this.#jobs.map((job) => job.batchId));
		this.#batches = this.#batches.filter((batch) => used.has(batch.id));
	}

	/** State changes are published right away and saved soon after. */
	#changed(): void {
		this.#notify();
		if (this.#stopped) return;
		this.#saveTimer ??= setTimeout(() => {
			this.#saveTimer = null;
			void this.#save();
		}, SAVE_DELAY_MS);
	}

	/** Progress arrives for every block of data, so it is published at a limited rate. */
	#progressed(): void {
		this.#notifyTimer ??= setTimeout(() => this.#notify(), NOTIFY_INTERVAL_MS);
	}

	#notify(): void {
		if (this.#notifyTimer) clearTimeout(this.#notifyTimer);
		this.#notifyTimer = null;
		if (!this.#listeners.size) return;
		const snapshot = this.snapshot();
		this.#listeners.forEach((listener) => listener(snapshot));
	}

	#save(): Promise<void> {
		return this.#dependencies.store.save({ jobs: this.#jobs, batches: this.#batches });
	}
}
