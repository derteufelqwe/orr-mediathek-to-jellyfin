/** The download queue: scheduling, state changes, persistence and notifications. */
import type { Batch, Job, JobSpec, QueueSnapshot } from '../../shared/types.ts';
import { isPending, moveUnit } from '../../shared/units.ts';
import { AppError, errorMessage } from '../errors.ts';
import type { JsonStore } from '../json-store.ts';
import type { Library } from '../library.ts';
import { upgradeItem } from '../migrate.ts';
import type { JobRunner } from './runner.ts';
import { speedMeter } from './speed.ts';
import type { TransferProgress } from './transfer.ts';

export interface QueueState {
	jobs: Job[];
	batches: Batch[];
}

interface QueueDependencies {
	runner: JobRunner;
	library: Library;
	store: JsonStore<QueueState>;
	maxParallel: number;
	/** Called when nothing is left to run and at least one video was saved */
	onFinished?: () => Promise<void>;
}

const NOTIFY_INTERVAL_MS = 500;
const SAVE_DELAY_MS = 1000;
const MAX_FINISHED_JOBS = 100;

interface Run {
	controller: AbortController;
	finished: Promise<void>;
}

/** File systems may ignore case, so targets are compared that way */
const targetKey = (job: JobSpec) => job.target.toLowerCase();

const createJob = (spec: JobSpec): Job => ({
	...spec,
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
});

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

	add(jobs: JobSpec[], batch: Batch | null = null): void {
		this.#assertNoConflicts(jobs);
		this.#dropEarlierEntries(jobs);
		if (batch) this.#batches.push(batch);
		this.#jobs.push(...jobs.map(createJob));
		this.#update();
	}

	pause(id: string): void {
		const job = this.#find(id);
		if (job.state !== 'active' && job.state !== 'queued') return;
		job.state = 'paused';
		job.bytesPerSecond = 0;
		if (!job.resumable) this.#resetProgress(job);
		this.#runs.get(id)?.controller.abort();
		this.#update();
	}

	resume(id: string): void {
		const job = this.#find(id);
		if (job.state !== 'paused') return;
		job.state = 'queued';
		this.#update();
	}

	retry(id: string): void {
		const job = this.#find(id);
		if (job.state !== 'failed') return;
		job.state = 'queued';
		job.error = null;
		if (!job.resumable) this.#resetProgress(job);
		this.#update();
	}

	remove(id: string): void {
		const job = this.#find(id);
		this.#jobs = this.#jobs.filter((candidate) => candidate !== job);
		const run = this.#runs.get(id);
		run?.controller.abort();
		if (job.state !== 'done') this.#discard(job, run?.finished);
		this.#pruneBatches();
		this.#update();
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

	/** No title is queued twice, and no two downloads write the same file. */
	#assertNoConflicts(jobs: JobSpec[]): void {
		const items = this.pendingItemIds();
		const targets = new Set(this.#jobs.filter(isPending).map(targetKey));
		for (const job of jobs) {
			if (items.has(job.item.id)) {
				throw new AppError(`„${job.item.title}“ ist schon in der Warteschlange.`, 409);
			}
			if (targets.has(targetKey(job))) {
				throw new AppError(`Ein anderer Download schreibt schon nach ${job.target}.`, 409);
			}
			items.add(job.item.id);
			targets.add(targetKey(job));
		}
	}

	/** New jobs replace older finished or failed entries for the same title. */
	#dropEarlierEntries(jobs: JobSpec[]): void {
		const items = new Set(jobs.map((job) => job.item.id));
		const targets = new Set(jobs.map(targetKey));
		const replaced = this.#jobs.filter((job) => !isPending(job) && items.has(job.item.id));
		this.#jobs = this.#jobs.filter((job) => !replaced.includes(job));
		for (const old of replaced) {
			// A part file at the same target is left for the new job to continue
			if (old.state === 'failed' && !targets.has(targetKey(old))) this.#discard(old);
		}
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
				const shared = this.#jobs.some(
					(other) => isPending(other) && targetKey(other) === targetKey(job)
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

		const measure = speedMeter();
		const onProgress = (progress: TransferProgress) => {
			if (controller.signal.aborted) return;
			job.bytesPerSecond = measure(progress.downloadedBytes) ?? job.bytesPerSecond;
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
				this.#update();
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

	/** After a change of state: start what may start now, then tell everyone. */
	#update(): void {
		this.#schedule();
		this.#changed();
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
