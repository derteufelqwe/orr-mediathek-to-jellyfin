import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { JobReport, JobRunner, RunResult } from '../src/lib/server/download/runner.ts';
import { JsonStore } from '../src/lib/server/json-store.ts';
import { Library } from '../src/lib/server/library.ts';
import { Pipeline, type PipelineState } from '../src/lib/server/pipeline/pipeline.ts';
import type { Job, JobSpec, JobState } from '../src/lib/shared/types.ts';
import { item, newJob, temporaryDirectories } from './helpers.ts';

const temporaryDirectory = temporaryDirectories();

const nameOf = (job: Job) =>
	job.source.kind === 'mediathek' ? job.source.item.id : job.metadata.title;

const newUpload = (title: string): JobSpec => ({
	batchId: null,
	source: { kind: 'upload', originalName: `${title}.mkv`, size: 100 },
	target: `movies/${title}/${title}.mkv`,
	metadata: { title, year: null, genre: '', plot: '' },
	series: null,
	overwrite: false
});

/** A runner whose jobs finish only when the test says so. */
function controlledRunner() {
	const running = new Map<
		string,
		{ report: JobReport; succeed: () => void; fail: (message: string) => void }
	>();
	const discarded: string[] = [];
	const runner: JobRunner = {
		run: (job, signal, report) =>
			new Promise<RunResult>((resolve, reject) => {
				running.set(nameOf(job), {
					report,
					succeed: () => resolve({ target: job.target, sizeBytes: 5, warning: null }),
					fail: (message) => reject(new Error(message))
				});
				signal.addEventListener('abort', () => reject(signal.reason));
			}),
		discard: async (job) => void discarded.push(nameOf(job))
	};
	return { runner, running, discarded };
}

async function setUp(parallelLimit = 1, directory?: string, onFinished?: () => Promise<void>) {
	const root = directory ?? (await temporaryDirectory());
	const fake = controlledRunner();
	const library = new Library(path.join(root, 'library.json'), root);
	await library.load();
	const pipeline = new Pipeline({
		runner: fake.runner,
		library,
		store: new JsonStore<PipelineState>(path.join(root, 'queue.json')),
		parallelLimit,
		onFinished
	});
	await pipeline.load();
	const states = () =>
		Object.fromEntries(pipeline.snapshot().jobs.map((job) => [nameOf(job), job.state])) as Record<
			string,
			JobState
		>;
	const job = (name: string) =>
		pipeline.snapshot().jobs.find((entry) => nameOf(entry) === name) as Job;
	return { ...fake, pipeline, states, job, root };
}

describe('pipeline', () => {
	it('runs only as many jobs as allowed, in order', async () => {
		const { pipeline, running, states, root } = await setUp(2);
		pipeline.add([newJob('a'), newJob('b'), newJob('c')]);
		expect(states()).toEqual({ a: 'active', b: 'active', c: 'queued' });

		await writeFile(path.join(root, 'done.mp4'), '');
		running.get('a')?.succeed();
		await vi.waitFor(() => expect(states()).toEqual({ a: 'done', b: 'active', c: 'active' }));
		await pipeline.shutdown();
	});

	it('keeps the place of a job while it is processed', async () => {
		const { pipeline, running, states, job } = await setUp();
		pipeline.add([newJob('a'), newUpload('b')]);
		running.get('a')?.report({ stage: 'process', progress: 0 });
		running.get('a')?.report({ waiting: true });
		expect(job('a')).toMatchObject({ state: 'active', stage: 'process', waiting: true });
		expect(states().b).toBe('queued');

		running.get('a')?.succeed();
		await vi.waitFor(() => expect(job('b')).toMatchObject({ state: 'active', stage: 'upload' }));
		await pipeline.shutdown();
	});

	it('reports once when everything has run', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const onFinished = vi.fn(async () => {});
		const { pipeline, running, states } = await setUp(2, undefined, onFinished);
		pipeline.add([newJob('a'), newJob('b'), newJob('c')]);

		running.get('a')?.succeed();
		await vi.waitFor(() => expect(states().c).toBe('active'));
		running.get('b')?.fail('Netz weg');
		await vi.waitFor(() => expect(states().b).toBe('failed'));
		expect(onFinished).not.toHaveBeenCalled();

		running.get('c')?.succeed();
		await vi.waitFor(() => expect(onFinished).toHaveBeenCalledTimes(1));
		await pipeline.shutdown();
		vi.restoreAllMocks();
	});

	it('reports saved videos if the rest is paused, but not a run without any', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const onFinished = vi.fn(async () => {});
		const { pipeline, running, states, job } = await setUp(1, undefined, onFinished);
		pipeline.add([newJob('a'), newJob('b')]);
		running.get('a')?.succeed();
		await vi.waitFor(() => expect(states().b).toBe('active'));
		pipeline.pause(job('b').id);
		await vi.waitFor(() => expect(onFinished).toHaveBeenCalledTimes(1));

		pipeline.resume(job('b').id);
		await vi.waitFor(() => expect(states().b).toBe('active'));
		running.get('b')?.fail('Netz weg');
		await vi.waitFor(() => expect(states().b).toBe('failed'));
		expect(onFinished).toHaveBeenCalledTimes(1);
		await pipeline.shutdown();
		vi.restoreAllMocks();
	});

	it('keeps the error of a failed job and runs it again on retry', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { pipeline, running, job } = await setUp();
		pipeline.add([newJob('a')]);
		running.get('a')?.fail('Netz weg');
		await vi.waitFor(() => expect(job('a')).toMatchObject({ state: 'failed', error: 'Netz weg' }));

		pipeline.retry(job('a').id);
		expect(job('a')).toMatchObject({ state: 'active', error: null });
		await pipeline.shutdown();
		vi.restoreAllMocks();
	});

	it('does not download again after a pause during processing', async () => {
		const { pipeline, running, job } = await setUp();
		pipeline.add([newJob('a')]);
		running.get('a')?.report({ stage: 'process', progress: 0 });
		running.get('a')?.report({ progress: 0.5 });
		pipeline.pause(job('a').id);
		expect(job('a')).toMatchObject({ state: 'paused', stage: 'process', progress: 0 });
		pipeline.resume(job('a').id);
		await vi.waitFor(() => expect(job('a')).toMatchObject({ state: 'active', stage: 'process' }));
		await pipeline.shutdown();
	});

	it('lets the next job run while one is paused', async () => {
		const { pipeline, states, job } = await setUp();
		pipeline.add([newJob('a'), newJob('b')]);
		pipeline.pause(job('a').id);
		expect(states()).toEqual({ a: 'paused', b: 'active' });
		pipeline.resume(job('a').id);
		expect(states()).toEqual({ a: 'queued', b: 'active' });
		await pipeline.shutdown();
	});

	it('restarts a job that was paused and resumed right away', async () => {
		const { pipeline, running, job } = await setUp();
		pipeline.add([newJob('a')]);
		const first = running.get('a');
		pipeline.pause(job('a').id);
		pipeline.resume(job('a').id);
		await vi.waitFor(() => expect(job('a').state).toBe('active'));
		expect(running.get('a')).not.toBe(first);
		await pipeline.shutdown();
	});

	it('does not pause an upload', async () => {
		const { pipeline, job } = await setUp();
		pipeline.add([newUpload('a')]);
		expect(() => pipeline.pause(job('a').id)).toThrow('nicht pausieren');
		await pipeline.shutdown();
	});

	it('deletes the unfinished files of a cancelled job', async () => {
		const { pipeline, discarded, job } = await setUp();
		pipeline.add([newJob('a')]);
		pipeline.remove(job('a').id);
		await vi.waitFor(() => expect(discarded).toEqual(['a']));
		expect(pipeline.snapshot().jobs).toEqual([]);
		expect(() => pipeline.pause('missing')).toThrow('nicht mehr');
	});

	it('rejects the same title or file twice', async () => {
		const { pipeline } = await setUp();
		pipeline.add([newJob('a')]);
		expect(() => pipeline.add([newJob('a', { target: 'x.mp4' })])).toThrow('schon in der');
		expect(() => pipeline.add([newJob('b', { target: 'filme/A/a.mp4' })])).toThrow(
			'schreibt schon'
		);
		// Processing may change the extension, so it does not tell targets apart
		expect(() => pipeline.add([newJob('b', { target: 'Filme/a/a.mkv' })])).toThrow(
			'schreibt schon'
		);
		expect(pipeline.snapshot().jobs).toHaveLength(1);
		await pipeline.shutdown();
	});

	it('continues interrupted work after a restart', async () => {
		const first = await setUp(2);
		first.pipeline.add([newJob('a'), newJob('b'), newJob('c')], { id: 'B', label: 'Staffel 1' });
		first.running.get('b')?.report({ stage: 'process', progress: 0 });
		first.pipeline.pause(first.job('c').id);
		await first.pipeline.shutdown();

		// The video that is already staged goes first
		const second = await setUp(1, first.root);
		expect(second.states()).toEqual({ a: 'queued', b: 'active', c: 'paused' });
		expect(second.job('b').stage).toBe('process');
		expect(second.pipeline.snapshot().batches).toHaveLength(1);
		await second.pipeline.shutdown();
	});

	it('fails uploads that a restart interrupted', async () => {
		const first = await setUp();
		first.pipeline.add([newUpload('a'), newUpload('b')]);
		await first.pipeline.shutdown();

		const second = await setUp(1, first.root);
		expect(second.states()).toEqual({ a: 'failed', b: 'failed' });
		expect(second.job('a').error).toContain('Upload unterbrochen');
		await second.pipeline.shutdown();
	});

	it('takes over downloads saved before there was a pipeline', async () => {
		const root = await temporaryDirectory();
		const old = {
			item: item({ id: 'zdf:a' }),
			options: { quality: 'best', audio: 'main', subtitles: false, writeNfo: false },
			batchId: null,
			target: 'movies/a/a.mp4',
			metadata: { title: 'a', year: null, genre: '', plot: '' },
			series: null,
			overwrite: false,
			id: '1',
			state: 'active',
			progress: 0.5,
			downloadedBytes: 100,
			totalBytes: 200,
			bytesPerSecond: 0,
			resolvedQuality: null,
			resumable: true,
			error: null,
			warning: null
		};
		await writeFile(path.join(root, 'queue.json'), JSON.stringify({ jobs: [old], batches: [] }));

		const { pipeline, job, discarded } = await setUp(1, root);

		expect(job('zdf:a')).toMatchObject({ state: 'active', stage: 'download', progress: 0 });
		expect(discarded).toEqual(['zdf:a']);
		await pipeline.shutdown();
	});

	it('starts empty if the saved jobs are damaged', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const root = await temporaryDirectory();
		await writeFile(path.join(root, 'queue.json'), '{ nope');
		const { pipeline } = await setUp(1, root);
		expect(pipeline.snapshot().jobs).toEqual([]);
		vi.restoreAllMocks();
	});
});
