/** The pipeline: scheduling, state changes, persistence and notifications. */
import type { Batch, Job, JobSpec, QueueSnapshot } from '../../shared/types.ts';
import { isPending, moveUnit } from '../../shared/units.ts';
import type { JobReport, JobRunner } from '../download/runner.ts';
import { speedMeter } from '../download/speed.ts';
import { AppError, errorMessage } from '../errors.ts';
import type { JsonStore } from '../json-store.ts';
import type { Library } from '../library.ts';
import { upgradeJob } from '../migrate.ts';
import { targetKey } from './staging.ts';

export interface PipelineState {
	jobs: Job[];
	batches: Batch[];
}

interface PipelineDependencies {
	runner: JobRunner;
	library: Library;
	store: JsonStore<PipelineState>;
	/** How many jobs are in the pipeline at once, from download to library */
	parallelLimit: number;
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

const UPLOAD_INTERRUPTED = 'Upload unterbrochen. Bitte die Datei erneut hochladen.';

const itemIdOf = (job: JobSpec) => (job.source.kind === 'mediathek' ? job.source.item.id : null);

const createJob = (spec: JobSpec): Job => ({
	...spec,
	id: crypto.randomUUID(),
	state: 'queued',
	stage: spec.source.kind === 'upload' ? 'upload' : 'download',
	waiting: false,
	progress: 0,
	downloadedBytes: 0,
	totalBytes: null,
	bytesPerSecond: 0,
	resolvedQuality: null,
	resumable: false,
	videoCodec: null,
	transcoded: null,
	captionsUrl: null,
	error: null,
	warning: null
});

export class Pipeline {
	readonly #dependencies: PipelineDependencies;
	readonly #runs = new Map<string, Run>();
	readonly #listeners = new Set<(snapshot: QueueSnapshot) => void>();
	#jobs: Job[] = [];
	#batches: Batch[] = [];
	#notifyTimer: NodeJS.Timeout | null = null;
	#saveTimer: NodeJS.Timeout | null = null;
	#stopped = false;
	/** A video was saved since the last onFinished */
	#saved = false;

	constructor(dependencies: PipelineDependencies) {
		this.#dependencies = dependencies;
	}

	/** Restores the saved jobs. Work interrupted by a restart is queued again. */
	async load(): Promise<void> {
		const state = await this.#dependencies.store.load();
		this.#batches = state?.batches ?? [];
		const saved = (state?.jobs ?? []).map(upgradeJob);
		this.#jobs = saved.map(({ job }) => {
			const restored: Job = { ...job, bytesPerSecond: 0, waiting: false };
			// A browser's upload cannot be continued after a restart
			if (job.stage === 'upload' && isPending(job)) {
				return { ...restored, state: 'failed', progress: 0, error: UPLOAD_INTERRUPTED };
			}
			if (job.state === 'active') {
				restored.state = 'queued';
				if (!job.resumable) restored.progress = 0;
			}
			return restored;
		});
		// Before anything starts, so that old files are gone before new ones are written
		for (const { job, legacy } of saved) {
			if (!legacy) continue;
			await this.#dependencies.runner
				.discard(job)
				.catch((error) => console.error('Cannot remove partial download:', error));
		}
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
		const ids = this.#jobs.filter(isPending).map(itemIdOf);
		return new Set(ids.filter((id) => id !== null));
	}

	subscribe(listener: (snapshot: QueueSnapshot) => void): () => void {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	/** Returns the ids of the new jobs, in the order given. */
	add(specs: JobSpec[], batch: Batch | null = null): string[] {
		this.#assertNoConflicts(specs);
		this.#dropEarlierEntries(specs);
		if (batch) this.#batches.push(batch);
		const jobs = specs.map(createJob);
		this.#jobs.push(...jobs);
		this.#update();
		return jobs.map((job) => job.id);
	}

	pause(id: string): void {
		const job = this.#find(id);
		if (job.state !== 'active' && job.state !== 'queued') return;
		if (job.stage === 'upload') {
			throw new AppError('Ein Upload lässt sich nicht pausieren.', 409);
		}
		job.state = 'paused';
		job.waiting = false;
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

	/** Stops all work and saves the jobs, so they continue after a restart. */
	async shutdown(): Promise<void> {
		this.#stopped = true;
		const runs = [...this.#runs.values()];
		runs.forEach((run) => run.controller.abort());
		await Promise.allSettled(runs.map((run) => run.finished));
		if (this.#saveTimer) clearTimeout(this.#saveTimer);
		if (this.#notifyTimer) clearTimeout(this.#notifyTimer);
		await this.#save();
	}

	/** No title is queued twice, and no two jobs write the same file. */
	#assertNoConflicts(specs: JobSpec[]): void {
		const items = this.pendingItemIds();
		const targets = new Set(this.#jobs.filter(isPending).map((job) => targetKey(job.target)));
		for (const spec of specs) {
			if (spec.source.kind === 'mediathek') {
				const { id, title } = spec.source.item;
				if (items.has(id)) {
					throw new AppError(`„${title}“ ist schon in der Warteschlange.`, 409);
				}
				items.add(id);
			}
			if (targets.has(targetKey(spec.target))) {
				throw new AppError(`Ein anderer Auftrag schreibt schon nach ${spec.target}.`, 409);
			}
			targets.add(targetKey(spec.target));
		}
	}

	/** New jobs replace older finished or failed entries for the same title or upload. */
	#dropEarlierEntries(specs: JobSpec[]): void {
		const items = new Set(specs.map(itemIdOf).filter((id) => id !== null));
		const targets = new Set(specs.map((spec) => targetKey(spec.target)));
		const replaced = this.#jobs.filter((job) => {
			if (isPending(job)) return false;
			const itemId = itemIdOf(job);
			if (itemId) return items.has(itemId);
			return job.state === 'failed' && targets.has(targetKey(job.target));
		});
		this.#jobs = this.#jobs.filter((job) => !replaced.includes(job));
		for (const old of replaced) {
			// Files of the same target are left for the new job to continue
			if (old.state === 'failed' && !targets.has(targetKey(old.target))) this.#discard(old);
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

	/** Deletes a job's unfinished files, once its run has let go of them. */
	#discard(job: Job, stopped: Promise<void> = Promise.resolve()): void {
		void stopped
			.then(async () => {
				const shared = this.#jobs.some(
					(other) => isPending(other) && targetKey(other.target) === targetKey(job.target)
				);
				if (!shared) await this.#dependencies.runner.discard(job);
			})
			.catch((error) => console.error('Cannot remove partial download:', error));
	}

	#schedule(): void {
		if (this.#stopped) return;
		let active = this.#jobs.filter((job) => job.state === 'active').length;
		// Jobs that already take up staging space go first, to free it
		const queued = this.#jobs.filter((job) => job.state === 'queued');
		const inOrder = [
			...queued.filter((job) => job.stage === 'process'),
			...queued.filter((job) => job.stage !== 'process')
		];
		for (const job of inOrder) {
			if (active >= this.#dependencies.parallelLimit) break;
			// A job that was just paused may still be shutting down
			if (this.#runs.has(job.id)) continue;
			active++;
			this.#start(job);
		}
	}

	#start(job: Job): void {
		const controller = new AbortController();
		job.state = 'active';
		job.error = null;
		if (job.stage !== 'process') job.warning = null;

		let measure = speedMeter();
		const report: JobReport = ({ progress, downloadedBytes, totalBytes, resumable, ...facts }) => {
			const turn =
				(facts.stage !== undefined && facts.stage !== job.stage) || facts.waiting !== undefined;
			// Facts hold even for a run that is being stopped, its progress does not
			Object.assign(job, facts);
			if (turn) {
				measure = speedMeter();
				job.bytesPerSecond = 0;
			}
			if (!controller.signal.aborted || turn) {
				if (downloadedBytes !== undefined) {
					job.bytesPerSecond = measure(downloadedBytes) ?? job.bytesPerSecond;
					job.downloadedBytes = downloadedBytes;
				}
				if (progress !== undefined) job.progress = progress;
				if (totalBytes !== undefined) job.totalBytes = totalBytes;
				if (resumable !== undefined) job.resumable = resumable;
			}
			if (turn) this.#changed();
			else this.#progressed();
		};

		const finished = this.#dependencies.runner
			.run(job, controller.signal, report)
			.then(async (result) => {
				// The video is in place, even if a pause or shutdown came in meanwhile
				if (job.source.kind === 'mediathek') {
					await this.#dependencies.library.record(job.source.item.id, result.target);
				}
				this.#saved = true;
				Object.assign(job, {
					state: 'done',
					waiting: false,
					progress: 1,
					bytesPerSecond: 0,
					downloadedBytes: result.sizeBytes,
					totalBytes: result.sizeBytes,
					target: result.target,
					warning: result.warning
				});
				this.#pruneFinished();
				// The staged video is gone: after a crash, this job must not be processed again
				await this.#save();
			})
			.catch((error) => {
				// Pause, removal and shutdown have already set the state they want
				if (controller.signal.aborted) return;
				console.error(`Job for ${job.target} failed:`, error);
				job.state = 'failed';
				job.waiting = false;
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
