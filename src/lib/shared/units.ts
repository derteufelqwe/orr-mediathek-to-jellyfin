/**
 * The queue is shown and reordered in units: a single job, or all jobs that were
 * queued together as one batch.
 */
import type { Batch, Job, JobState } from './types.ts';

export interface Unit {
	key: string;
	batch: Batch | null;
	jobs: Job[];
}

export const unitKey = (job: Job): string =>
	job.batchId ? `batch:${job.batchId}` : `job:${job.id}`;

export function groupUnits(jobs: readonly Job[], batches: readonly Batch[]): Unit[] {
	const units = new Map<string, Unit>();
	for (const job of jobs) {
		const key = unitKey(job);
		let unit = units.get(key);
		if (!unit) {
			const batch = batches.find((candidate) => candidate.id === job.batchId) ?? null;
			unit = { key, batch, jobs: [] };
			units.set(key, unit);
		}
		unit.jobs.push(job);
	}
	return [...units.values()];
}

/** Returns the jobs reordered so that unit `from` takes the position of unit `to`. */
export function moveUnit(jobs: readonly Job[], from: string, to: string): Job[] {
	const units = groupUnits(jobs, []);
	const source = units.findIndex((unit) => unit.key === from);
	const destination = units.findIndex((unit) => unit.key === to);
	if (source < 0 || destination < 0 || source === destination) return [...jobs];
	units.splice(destination, 0, ...units.splice(source, 1));
	return units.flatMap((unit) => unit.jobs);
}

const has = (unit: Unit, ...states: JobState[]) =>
	unit.jobs.some((job) => states.includes(job.state));

export function queueSections(jobs: readonly Job[], batches: readonly Batch[]) {
	const units = groupUnits(jobs, batches);
	const running = units.filter((unit) => has(unit, 'active', 'paused'));
	return {
		running,
		waiting: units.filter((unit) => !running.includes(unit) && has(unit, 'queued')),
		// Includes batches where some jobs failed, so their finished ones stay visible
		finished: units.filter((unit) => !has(unit, 'active', 'paused', 'queued') && has(unit, 'done')),
		failed: jobs.filter((job) => job.state === 'failed')
	};
}

export const unitProgress = (unit: Unit): number =>
	unit.jobs.reduce((sum, job) => sum + job.progress, 0) / unit.jobs.length;
