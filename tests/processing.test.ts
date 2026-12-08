import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { processStaged } from '../src/lib/server/pipeline/process.ts';
import { Semaphore } from '../src/lib/server/pipeline/semaphore.ts';
import { stagedFile } from '../src/lib/server/pipeline/staging.ts';
import {
	needsTranscode,
	readProbe,
	transcodeArguments,
	transcodedExtension,
	type TranscodeOptions
} from '../src/lib/server/pipeline/transcode.ts';
import type { Job } from '../src/lib/shared/types.ts';
import { activeJob, newJob, processing, reportInto, temporaryDirectories } from './helpers.ts';

const temporaryDirectory = temporaryDirectories();
const signal = () => new AbortController().signal;

describe('codec rule', () => {
	it('keeps H.264 and H.265 and converts everything else', () => {
		for (const codec of ['h264', 'hevc']) expect(needsTranscode(codec), codec).toBe(false);
		for (const codec of ['vp9', 'av1', 'mpeg2video', 'vc1', 'mpeg4']) {
			expect(needsTranscode(codec), codec).toBe(true);
		}
	});

	it('keeps MP4 as MP4 and puts the rest into Matroska', () => {
		expect(transcodedExtension('a.MOV')).toBe('.mp4');
		expect(transcodedExtension('a.webm')).toBe('.mkv');
		const mp4 = transcodeArguments('in', 'out.part', 0, 'a.mp4').join(' ');
		expect(mp4).toContain('-c:v libx265 -preset medium -crf 20');
		expect(mp4).toContain('-tag:v hvc1 -movflags +faststart -f mp4');
		const mkv = transcodeArguments('in', 'out.part', 1, 'a.mkv').join(' ');
		expect(mkv).toContain('-map 0:1 -map 0:a? -map 0:s? -map 0:t?');
		expect(mkv).toContain('-f matroska');
		expect(mkv).not.toContain('hvc1');
	});

	it('looks past cover pictures and refuses what is no video', () => {
		const cover = { index: 0, codec_type: 'video', codec_name: 'mjpeg' };
		expect(
			readProbe({
				streams: [
					{ ...cover, disposition: { attached_pic: 1 } },
					{ index: 1, codec_type: 'video', codec_name: 'h264' }
				],
				format: { format_name: 'matroska,webm', duration: '12.5' }
			})
		).toEqual({ codec: 'h264', stream: 1, durationSeconds: 12.5 });
		expect(() => readProbe({ streams: [] })).toThrow('kein Video');
		expect(() => readProbe({ streams: [cover], format: { format_name: 'hls' } })).toThrow(
			'kein Video'
		);
	});
});

describe('processing', () => {
	async function setUp(codec: string, target = 'movies/a/a.mp4') {
		const root = await temporaryDirectory();
		const transcodes: TranscodeOptions[] = [];
		const dependencies = {
			...processing(root),
			ffmpegPath: 'unused',
			probe: async () => ({ codec, stream: 0, durationSeconds: 60 }),
			transcode: async (options: TranscodeOptions) => {
				transcodes.push(options);
				await writeFile(options.output, 'transcoded');
			}
		};
		const staged = stagedFile(dependencies.stagingDir, target);
		await mkdir(path.dirname(staged), { recursive: true });
		await writeFile(staged, 'original');
		const job = activeJob(newJob('a', { target }), { stage: 'process' });
		const run = (running: Job = job, abort = signal()) =>
			processStaged(running, abort, reportInto(running), dependencies);
		const library = (name: string) => path.join(dependencies.libraryDir, ...name.split('/'));
		return { job, run, staged, transcodes, library, dependencies };
	}

	it('copies H.264 unchanged and empties staging', async () => {
		const { job, run, library, transcodes, dependencies } = await setUp('h264');

		const result = await run();

		expect(result).toEqual({ target: 'movies/a/a.mp4', sizeBytes: 8, warning: null });
		expect(job).toMatchObject({ videoCodec: 'h264', transcoded: false });
		expect(await readFile(library(result.target), 'utf8')).toBe('original');
		expect(await readdir(dependencies.stagingDir)).toEqual([]);
		expect(transcodes).toEqual([]);
	});

	it('converts other codecs, changing the extension if needed', async () => {
		const { run, library } = await setUp('vp9', 'movies/a/a.webm');

		const result = await run();

		expect(result.target).toBe('movies/a/a.mkv');
		expect(await readFile(library(result.target), 'utf8')).toBe('transcoded');
		expect(existsSync(library('movies/a/a.mkv.part'))).toBe(false);
	});

	it('waits for the transcoder and can be stopped while waiting', async () => {
		const { job, run, staged, transcodes, dependencies } = await setUp('av1');
		const release = await dependencies.transcoder.acquire(signal());
		const controller = new AbortController();
		const running = run(job, controller.signal);

		await expect.poll(() => job.waiting).toBe(true);
		controller.abort();

		await expect(running).rejects.toThrow(/abort/i);
		expect(transcodes).toEqual([]);
		expect(existsSync(staged)).toBe(true);
		release();
	});

	it('keeps the staged video and no part file when it fails', async () => {
		const { job, staged, library, dependencies } = await setUp('av1');
		const failing = processStaged(job, signal(), reportInto(job), {
			...dependencies,
			transcode: async ({ output }) => {
				await writeFile(output, 'half');
				throw new Error('broken');
			}
		});

		await expect(failing).rejects.toThrow('broken');
		expect(existsSync(staged)).toBe(true);
		expect(existsSync(library('movies/a/a.mp4.part'))).toBe(false);
	});

	it('does not overwrite a video in the library', async () => {
		const { run, library } = await setUp('h264');
		await mkdir(path.dirname(library('movies/a/a.mp4')), { recursive: true });
		await writeFile(library('movies/a/a.mp4'), 'keep');

		await expect(run()).rejects.toThrow('existiert bereits');
		expect(await readFile(library('movies/a/a.mp4'), 'utf8')).toBe('keep');
	});

	it('downloads again if the staged video is gone', async () => {
		const { job, run } = await setUp('h264');

		await expect(run({ ...job, target: 'movies/b/b.mp4' })).rejects.toThrow('fehlt');
	});
});

describe('semaphore', () => {
	it('hands the place to the next in line', async () => {
		const semaphore = new Semaphore(1);
		const order: string[] = [];
		const first = await semaphore.acquire(signal());
		const second = semaphore.acquire(signal()).then((release) => {
			order.push('second');
			return release;
		});
		const third = semaphore.acquire(signal()).then((release) => {
			order.push('third');
			return release;
		});

		first();
		(await second)();
		await third;

		expect(order).toEqual(['second', 'third']);
	});
});
