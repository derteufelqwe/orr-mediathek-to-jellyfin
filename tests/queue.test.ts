import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { DownloadQueue, type QueueState } from '../src/lib/server/download/queue.ts';
import type { JobRunner, RunResult } from '../src/lib/server/download/runner.ts';
import { JsonStore } from '../src/lib/server/download/store.ts';
import { Library } from '../src/lib/server/library.ts';
import type { Job, JobState } from '../src/lib/shared/types.ts';
import { newJob, temporaryDirectories } from './helpers.ts';

const temporaryDirectory = temporaryDirectories();

/** A runner whose downloads finish only when the test says so. */
function controlledRunner() {
	const running = new Map<string, { succeed: () => void; fail: (message: string) => void }>();
	const discarded: string[] = [];
	const runner: JobRunner = {
		run: (job, signal) =>
			new Promise<RunResult>((resolve, reject) => {
				running.set(job.item.id, {
					succeed: () => resolve({ target: job.target, resolvedQuality: '720p', warning: null }),
					fail: (message) => reject(new Error(message))
				});
				signal.addEventListener('abort', () => reject(signal.reason));
			}),
		discard: async (job) => void discarded.push(job.item.id)
	};
	return { runner, running, discarded };
}

async function setUp(maxParallel = 1, directory?: string, onFinished?: () => Promise<void>) {
	const root = directory ?? (await temporaryDirectory());
	const fake = controlledRunner();
	const library = new Library(path.join(root, 'library.json'), root);
	await library.load();
	const queue = new DownloadQueue({
		runner: fake.runner,
		library,
		store: new JsonStore<QueueState>(path.join(root, 'queue.json')),
		maxParallel,
		onFinished
	});
	await queue.load();
	const states = () =>
		Object.fromEntries(queue.snapshot().jobs.map((job) => [job.item.id, job.state])) as Record<
			string,
			JobState
		>;
	const job = (id: string) => queue.snapshot().jobs.find((entry) => entry.item.id === id) as Job;
	return { ...fake, queue, states, job, root };
}

describe('download queue', () => {
	it('runs only as many jobs as allowed, in order', async () => {
		const { queue, running, states, root } = await setUp(2);
		queue.add([newJob('a'), newJob('b'), newJob('c')]);
		expect(states()).toEqual({ a: 'active', b: 'active', c: 'queued' });

		await writeFile(path.join(root, 'done.mp4'), '');
		running.get('a')?.succeed();
		await vi.waitFor(() => expect(states()).toEqual({ a: 'done', b: 'active', c: 'active' }));
		await queue.shutdown();
	});

	it('reports once when everything has run', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const onFinished = vi.fn(async () => {});
		const { queue, running, states } = await setUp(2, undefined, onFinished);
		queue.add([newJob('a'), newJob('b'), newJob('c')]);

		running.get('a')?.succeed();
		await vi.waitFor(() => expect(states().c).toBe('active'));
		running.get('b')?.fail('Netz weg');
		await vi.waitFor(() => expect(states().b).toBe('failed'));
		expect(onFinished).not.toHaveBeenCalled();

		running.get('c')?.succeed();
		await vi.waitFor(() => expect(onFinished).toHaveBeenCalledTimes(1));
		await queue.shutdown();
		vi.restoreAllMocks();
	});

	it('reports saved videos if the rest is paused, but not a run without any', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const onFinished = vi.fn(async () => {});
		const { queue, running, states, job } = await setUp(1, undefined, onFinished);
		queue.add([newJob('a'), newJob('b')]);
		running.get('a')?.succeed();
		await vi.waitFor(() => expect(states().b).toBe('active'));
		queue.pause(job('b').id);
		await vi.waitFor(() => expect(onFinished).toHaveBeenCalledTimes(1));

		queue.resume(job('b').id);
		await vi.waitFor(() => expect(states().b).toBe('active'));
		running.get('b')?.fail('Netz weg');
		await vi.waitFor(() => expect(states().b).toBe('failed'));
		expect(onFinished).toHaveBeenCalledTimes(1);
		await queue.shutdown();
		vi.restoreAllMocks();
	});

	it('keeps the error of a failed job and runs it again on retry', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { queue, running, job } = await setUp();
		queue.add([newJob('a')]);
		running.get('a')?.fail('Netz weg');
		await vi.waitFor(() => expect(job('a')).toMatchObject({ state: 'failed', error: 'Netz weg' }));

		queue.retry(job('a').id);
		expect(job('a')).toMatchObject({ state: 'active', error: null });
		await queue.shutdown();
		vi.restoreAllMocks();
	});

	it('lets the next job run while one is paused', async () => {
		const { queue, states, job } = await setUp();
		queue.add([newJob('a'), newJob('b')]);
		queue.pause(job('a').id);
		expect(states()).toEqual({ a: 'paused', b: 'active' });
		queue.resume(job('a').id);
		expect(states()).toEqual({ a: 'queued', b: 'active' });
		await queue.shutdown();
	});

	it('restarts a job that was paused and resumed right away', async () => {
		const { queue, running, job } = await setUp();
		queue.add([newJob('a')]);
		const first = running.get('a');
		queue.pause(job('a').id);
		queue.resume(job('a').id);
		await vi.waitFor(() => expect(job('a').state).toBe('active'));
		expect(running.get('a')).not.toBe(first);
		await queue.shutdown();
	});

	it('deletes the part file of a cancelled job', async () => {
		const { queue, discarded, job } = await setUp();
		queue.add([newJob('a')]);
		queue.remove(job('a').id);
		await vi.waitFor(() => expect(discarded).toEqual(['a']));
		expect(queue.snapshot().jobs).toEqual([]);
		expect(() => queue.pause('missing')).toThrow('nicht mehr');
	});

	it('rejects the same title or target twice', async () => {
		const { queue } = await setUp();
		queue.add([newJob('a')]);
		expect(() => queue.add([newJob('a', { target: 'x.mp4' })])).toThrow('schon in der');
		expect(() => queue.add([newJob('b', { target: 'filme/A/a.mp4' })])).toThrow('schreibt schon');
		expect(queue.snapshot().jobs).toHaveLength(1);
		await queue.shutdown();
	});

	it('continues interrupted downloads after a restart', async () => {
		const first = await setUp();
		first.queue.add([newJob('a'), newJob('b')], { id: 'B', label: 'Staffel 1' });
		first.queue.pause(first.job('b').id);
		await first.queue.shutdown();

		const second = await setUp(1, first.root);
		expect(second.states()).toEqual({ a: 'active', b: 'paused' });
		expect(second.queue.snapshot().batches).toHaveLength(1);
		await second.queue.shutdown();
	});

	it('starts empty if the saved queue is damaged', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const root = await temporaryDirectory();
		await writeFile(path.join(root, 'queue.json'), '{ nope');
		const { queue } = await setUp(1, root);
		expect(queue.snapshot().jobs).toEqual([]);
		vi.restoreAllMocks();
	});
});
