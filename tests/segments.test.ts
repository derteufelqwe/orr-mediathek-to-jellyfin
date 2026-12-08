import { existsSync } from 'node:fs';
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { remux, RemuxOptions } from '../src/lib/server/download/ffmpeg.ts';
import type { TransferProgress } from '../src/lib/server/download/transfer.ts';
import { createRunner } from '../src/lib/server/download/runner.ts';
import { stagedFile } from '../src/lib/server/pipeline/staging.ts';
import {
	downloadSegments,
	loadPlaylists,
	type SegmentOptions
} from '../src/lib/server/download/segments.ts';
import { segmentDirectory } from '../src/lib/server/download/work-files.ts';
import type { ResolvedStreams } from '../src/lib/server/sources/source.ts';
import type { Job } from '../src/lib/shared/types.ts';
import { activeJob, newJob, processing, reportInto, temporaryDirectories } from './helpers.ts';

const temporaryDirectory = temporaryDirectories();
const URLS = { video: 'https://cdn.test/video.m3u8', audio: 'https://cdn.test/audio.m3u8' };

/** What the fake server delivers for a segment */
const content = (name: string) => Buffer.from(`${name};`.repeat(2000));

interface FakeOptions {
	segments?: number;
	/** How often a segment is cut off half way */
	failures?: number;
	/** An additional line in every playlist */
	extra?: string;
}

/** A CDN in memory: playlists "video" and "audio" with their segments. */
function fakeCdn({ segments = 4, failures = 0, extra }: FakeOptions = {}) {
	const requested: string[] = [];
	const load = { current: 0, highest: 0 };
	const fetchImpl = (async (input: string | URL) => {
		const name = new URL(input).pathname.slice(1);
		if (name.endsWith('.m3u8')) {
			const track = name.slice(0, -'.m3u8'.length);
			const lines = Array.from({ length: segments }, (_, i) => `#EXTINF:8.0,\n${track}${i}.ts`);
			return new Response(
				['#EXTM3U', extra, ...lines, '#EXT-X-ENDLIST'].filter(Boolean).join('\n')
			);
		}
		requested.push(name);
		load.highest = Math.max(load.highest, ++load.current);
		await new Promise((resolve) => setTimeout(resolve, 5));
		load.current--;
		const data = content(name);
		const body = failures-- > 0 ? data.subarray(0, data.length / 2) : data;
		return new Response(body, { headers: { 'content-length': String(data.length) } });
	}) as typeof fetch;
	return { fetchImpl, requested, load };
}

async function download(
	cdn: ReturnType<typeof fakeCdn>,
	directory: string,
	overrides: Partial<SegmentOptions> = {}
) {
	const signal = new AbortController().signal;
	const playlists = await loadPlaylists(URLS, signal, cdn.fetchImpl);
	if (playlists?.kind !== 'segments') throw new Error('expected segments');
	return downloadSegments(playlists, directory, {
		key: '1080p/main',
		connections: 3,
		signal,
		onProgress: () => {},
		fetchImpl: cdn.fetchImpl,
		...overrides
	});
}

const workDirectory = async () => path.join(await temporaryDirectory(), '.film.mp4.segments');

describe('segment download', () => {
	it('saves every segment and writes playlists for the local files', async () => {
		const cdn = fakeCdn();
		const directory = await workDirectory();
		const progress: TransferProgress[] = [];

		const result = await download(cdn, directory, {
			onProgress: (entry) => progress.push(entry)
		});

		const size = [...cdn.requested].reduce((sum, name) => sum + content(name).length, 0);
		expect(result).toEqual({ video: 'video.m3u8', audio: 'audio.m3u8', bytes: size });
		expect(await readFile(path.join(directory, 'video-00002.ts'))).toEqual(content('video2.ts'));
		expect(await readFile(path.join(directory, 'audio-00003.ts'))).toEqual(content('audio3.ts'));
		expect(await readFile(path.join(directory, 'video.m3u8'), 'utf8')).toBe(
			[
				'#EXTM3U',
				...[0, 1, 2, 3].map((i) => `#EXTINF:8.0,\nvideo-0000${i}.ts`),
				'#EXT-X-ENDLIST'
			].join('\n')
		);
		expect(existsSync(path.join(directory, '.ignore'))).toBe(true);
		expect(progress.at(-1)).toEqual({
			downloadedBytes: size,
			totalBytes: size,
			fraction: 0.99,
			resumable: true
		});
	});

	it.each([1, 3])('keeps %i requests running at a time', async (connections) => {
		const cdn = fakeCdn();
		await download(cdn, await workDirectory(), { connections });
		expect(cdn.load.highest).toBe(connections);
	});

	it('loads a segment again after the connection breaks', async () => {
		const cdn = fakeCdn({ failures: 2 });
		const directory = await workDirectory();
		const result = await download(cdn, directory);
		expect(cdn.requested).toHaveLength(10);
		expect(await readFile(path.join(directory, 'video-00000.ts'))).toEqual(content('video0.ts'));
		// Bytes of the broken attempts are not counted twice
		expect(result.bytes).toBeLessThan(8 * content('video0.ts').length + 100);
	});

	it('gives up on a segment that never arrives', async () => {
		const cdn = fakeCdn({ failures: 1000 });
		await expect(download(cdn, await workDirectory())).rejects.toThrow('Download abgebrochen');
	});

	it('only fetches what is missing', async () => {
		const directory = await workDirectory();
		await download(fakeCdn(), directory);
		await rm(path.join(directory, 'video-00001.ts'));
		await rm(path.join(directory, 'audio-00002.ts'));
		await writeFile(path.join(directory, 'audio-00002.ts.tmp'), 'half');

		const cdn = fakeCdn();
		await download(cdn, directory);

		expect(cdn.requested.sort()).toEqual(['audio2.ts', 'video1.ts']);
	});

	it('starts over for another stream', async () => {
		const directory = await workDirectory();
		await download(fakeCdn(), directory);

		const otherQuality = fakeCdn();
		await download(otherQuality, directory, { key: '720p/main' });
		expect(otherQuality.requested).toHaveLength(8);

		const otherLength = fakeCdn({ segments: 2 });
		await download(otherLength, directory, { key: '720p/main' });
		expect(otherLength.requested).toHaveLength(4);
		expect(await readdir(directory)).not.toContain('video-00003.ts');
	});

	it('stops when aborted and keeps finished segments', async () => {
		const directory = await workDirectory();
		const controller = new AbortController();
		const cdn = fakeCdn({ segments: 20 });
		const stopped = download(cdn, directory, {
			signal: controller.signal,
			onProgress: (progress) => {
				if (progress.fraction > 0.2) controller.abort();
			}
		});
		await expect(stopped).rejects.toThrow(/abort/i);
		const files = await readdir(directory);
		expect(files.filter((name) => name.endsWith('.ts')).length).toBeGreaterThan(0);
		expect(cdn.requested.length).toBeLessThan(40);
		expect(files).not.toContain('video.m3u8');
	});

	it('leaves playlists it cannot split to ffmpeg', async () => {
		const cdn = fakeCdn({ extra: '#EXT-X-KEY:METHOD=AES-128,URI="key"' });
		const signal = new AbortController().signal;
		expect(await loadPlaylists(URLS, signal, cdn.fetchImpl)).toBeNull();
	});
});

describe('adaptive download', () => {
	const job = (): Job => activeJob(newJob('film'));

	async function setUp(options: FakeOptions = {}, mergeFails = false) {
		const directories = processing(await temporaryDirectory());
		const target = stagedFile(directories.stagingDir, 'Filme/film/film.mp4');
		const library = path.join(directories.libraryDir, 'Filme', 'film', 'film.mp4');
		const merges: { options: RemuxOptions; files: string[] }[] = [];
		const merge: typeof remux = async (remuxOptions) => {
			const files = remuxOptions.cwd ? await readdir(remuxOptions.cwd) : [];
			merges.push({ options: remuxOptions, files });
			if (mergeFails) throw new Error('merge failed');
			await writeFile(remuxOptions.output, 'merged');
		};
		const streams: ResolvedStreams = {
			audioTracks: ['main'],
			captionsUrl: null,
			durationSeconds: 32,
			qualities: [
				{
					id: '1080p',
					kind: 'hls',
					height: 1080,
					sizeBytes: null,
					stream: { kind: 'hls', tracks: { main: URLS } }
				}
			]
		};
		const runner = createRunner({
			...directories,
			streams: async () => streams,
			ffmpegPath: 'ffmpeg',
			connections: 2,
			fetchImpl: fakeCdn(options).fetchImpl,
			remux: merge
		});
		const start = () => {
			const started = job();
			return runner.run(started, new AbortController().signal, reportInto(started));
		};
		return { runner, start, merges, target, library };
	}

	it('merges the local segments and removes them afterwards', async () => {
		const { start, merges, target, library } = await setUp();

		await start();

		expect(merges[0]?.options).toMatchObject({
			source: 'local',
			video: 'video.m3u8',
			audio: 'audio.m3u8',
			cwd: segmentDirectory(target),
			output: `${target}.part`
		});
		expect(merges[0]?.files).toContain('video-00003.ts');
		expect(await readFile(library, 'utf8')).toBe('merged');
		expect(existsSync(segmentDirectory(target))).toBe(false);
	});

	it('lets ffmpeg download what cannot be split', async () => {
		const { start, merges, target } = await setUp({ extra: '#EXT-X-MAP:URI="init.mp4"' });

		await start();

		expect(merges[0]?.options).toMatchObject({ source: 'network', ...URLS });
		expect(existsSync(segmentDirectory(target))).toBe(false);
	});

	it('keeps the segments of a failed job until it is discarded', async () => {
		const { runner, start, target } = await setUp({}, true);

		await expect(start()).rejects.toThrow('merge failed');
		expect(existsSync(segmentDirectory(target))).toBe(true);

		await runner.discard(job());
		expect(existsSync(segmentDirectory(target))).toBe(false);
	});
});
