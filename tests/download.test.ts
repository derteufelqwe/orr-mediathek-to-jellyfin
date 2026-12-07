import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { failureDetail, ffmpegArguments } from '../src/lib/server/download/ffmpeg.ts';
import { episodeNfo, movieNfo } from '../src/lib/server/download/nfo.ts';
import { downloadRanged } from '../src/lib/server/download/ranged.ts';
import { createRunner } from '../src/lib/server/download/runner.ts';
import { vttToSrt } from '../src/lib/server/download/subtitles.ts';
import type { TransferProgress } from '../src/lib/server/download/transfer.ts';
import { partStatePath } from '../src/lib/server/download/work-files.ts';
import type { ResolvedStreams } from '../src/lib/server/sources/source.ts';
import type { Job } from '../src/lib/shared/types.ts';
import { item, newJob, temporaryDirectories } from './helpers.ts';

const CONTENT = randomBytes(300_000);
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const temporaryDirectory = temporaryDirectories();
let server: Server | undefined;

interface ServeOptions {
	ranges?: boolean;
	/** How often a range request is cut off half way */
	failures?: number;
}

/** Serves CONTENT under any path and records the requested ranges. */
async function serve({ ranges = true, failures = 0 }: ServeOptions = {}) {
	const requested: string[] = [];
	server = createServer((request, response) => {
		const match = ranges ? /bytes=(\d+)-(\d+)/.exec(request.headers.range ?? '') : null;
		const body = match ? CONTENT.subarray(Number(match[1]), Number(match[2]) + 1) : CONTENT;
		if (request.method === 'GET') requested.push(request.headers.range ?? 'all');
		response.writeHead(match ? 206 : 200, {
			'Content-Length': body.length,
			...(ranges ? { 'Accept-Ranges': 'bytes' } : {})
		});
		if (request.method === 'HEAD') return response.end();
		if (match && failures-- > 0) {
			response.write(body.subarray(0, body.length >> 1), () => response.destroy());
			return;
		}
		response.end(body);
	});
	await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
	const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/video.mp4`;
	return { url, requested };
}

afterEach(() => {
	server?.closeAllConnections();
	server?.close();
});

const run = (url: string, file: string, progress: TransferProgress[] = []) =>
	downloadRanged(url, file, {
		connections: 4,
		signal: new AbortController().signal,
		onProgress: (entry) => progress.push(entry)
	});

describe('ranged download', () => {
	it('assembles the file from parallel ranges', async () => {
		const { url, requested } = await serve();
		const file = path.join(await temporaryDirectory(), 'a.part');
		const progress: TransferProgress[] = [];

		await run(url, file, progress);

		expect(digest(await readFile(file))).toBe(digest(CONTENT));
		expect(requested).toHaveLength(4);
		expect(progress.at(-1)).toMatchObject({ fraction: 1, resumable: true });
		expect(existsSync(partStatePath(file))).toBe(false);
	});

	it('continues a range after the connection breaks', async () => {
		const { url, requested } = await serve({ failures: 2 });
		const file = path.join(await temporaryDirectory(), 'a.part');
		await run(url, file);
		expect(digest(await readFile(file))).toBe(digest(CONTENT));
		expect(requested.length).toBeGreaterThan(4);
	});

	it('resumes from the saved progress', async () => {
		const { url, requested } = await serve();
		const file = path.join(await temporaryDirectory(), 'a.part');
		const size = CONTENT.length;
		const half = size / 2;
		const partial = Buffer.alloc(size);
		CONTENT.copy(partial, 0, 0, half);
		await writeFile(file, partial);
		await writeFile(
			partStatePath(file),
			JSON.stringify({ url, size, chunks: [{ start: 0, end: size - 1, done: half }] })
		);

		await run(url, file);

		expect(digest(await readFile(file))).toBe(digest(CONTENT));
		expect(requested).toEqual([`bytes=${half}-${size - 1}`]);
	});

	it('starts over if the saved progress belongs to another file', async () => {
		const { url, requested } = await serve();
		const file = path.join(await temporaryDirectory(), 'a.part');
		const size = CONTENT.length;
		await writeFile(file, Buffer.alloc(size));
		await writeFile(
			partStatePath(file),
			JSON.stringify({ url: 'other', size, chunks: [{ start: 0, end: size - 1, done: size }] })
		);
		await run(url, file);
		expect(digest(await readFile(file))).toBe(digest(CONTENT));
		expect(requested).toHaveLength(4);
	});

	it('uses one stream if the server has no ranges', async () => {
		const { url, requested } = await serve({ ranges: false });
		const file = path.join(await temporaryDirectory(), 'a.part');
		const progress: TransferProgress[] = [];
		await run(url, file, progress);
		expect(digest(await readFile(file))).toBe(digest(CONTENT));
		expect(requested).toEqual(['all']);
		expect(progress.at(-1)?.resumable).toBe(false);
	});

	it('gives up on a server that never answers', async () => {
		vi.useFakeTimers();
		const silent: typeof fetch = (_, init) =>
			new Promise((_resolve, reject) => {
				init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
			});
		const download = downloadRanged('https://host/video.mp4', 'unused', {
			connections: 1,
			signal: new AbortController().signal,
			onProgress: () => {},
			fetchImpl: silent
		});
		const failed = expect(download).rejects.toThrow('Zeitüberschreitung');
		await vi.advanceTimersByTimeAsync(60_000);
		await failed;
		vi.useRealTimers();
	});

	it('stops when aborted', async () => {
		const { url } = await serve();
		const file = path.join(await temporaryDirectory(), 'a.part');
		const controller = new AbortController();
		const download = downloadRanged(url, file, {
			connections: 2,
			signal: controller.signal,
			onProgress: () => controller.abort()
		});
		await expect(download).rejects.toThrow(/abort/i);
	});
});

describe('runner', () => {
	const job = (overrides: Parameters<typeof newJob>[1] = {}): Job => ({
		...newJob('film', overrides),
		id: '1',
		state: 'active',
		progress: 0,
		downloadedBytes: 0,
		totalBytes: null,
		bytesPerSecond: 0,
		resolvedQuality: null,
		resumable: false,
		error: null,
		warning: null
	});

	async function setUp() {
		const { url } = await serve();
		const downloadDir = await temporaryDirectory();
		const streams: ResolvedStreams = {
			audioTracks: ['main'],
			captionsUrl: null,
			durationSeconds: 60,
			qualities: [
				{
					id: 'high',
					kind: 'file',
					height: null,
					sizeBytes: null,
					stream: { kind: 'file', urls: { main: url }, extension: '.mp4' }
				}
			]
		};
		const runner = createRunner({
			streams: async () => streams,
			downloadDir,
			ffmpegPath: 'unused',
			connections: 2
		});
		const start = (target: Job) => runner.run(target, new AbortController().signal, () => {});
		return { runner, start, downloadDir };
	}

	it('writes the video with its metadata', async () => {
		const { start, downloadDir } = await setUp();
		const result = await start(
			job({ options: { quality: 'best', audio: 'main', subtitles: true, writeNfo: true } })
		);

		expect(result).toMatchObject({ target: 'Filme/film/film.mp4', resolvedQuality: 'high' });
		expect(result.warning).toBe('Keine Untertitel verfügbar.');
		const folder = path.join(downloadDir, 'Filme', 'film');
		expect(digest(await readFile(path.join(folder, 'film.mp4')))).toBe(digest(CONTENT));
		expect(await readFile(path.join(folder, 'film.nfo'), 'utf8')).toContain('<movie>');
		expect(existsSync(path.join(folder, 'film.mp4.part'))).toBe(false);
	});

	it('does not overwrite a file unless asked to', async () => {
		const { start } = await setUp();
		await start(job());
		await expect(start(job())).rejects.toThrow('existiert bereits');
		await expect(start(job({ overwrite: true }))).resolves.toBeDefined();
	});

	it('refuses targets outside the download directory', async () => {
		const { start } = await setUp();
		await expect(start(job({ target: '../outside.mp4' }))).rejects.toThrow('Ungültiger Zielpfad');
	});

	it('fails if the audio description is missing', async () => {
		const { start } = await setUp();
		const wanted = job({
			options: { quality: 'best', audio: 'ad', subtitles: false, writeNfo: false }
		});
		await expect(start(wanted)).rejects.toThrow('keine Audiodeskription');
	});
});

describe('ffmpeg arguments', () => {
	it('takes the audio from its own playlist', () => {
		const args = ffmpegArguments({
			video: 'https://v',
			audio: 'https://a',
			source: 'network',
			output: 'out.part'
		});
		expect(args.join(' ')).toContain('-map 0:v:0 -map 1:a:0 -c copy');
		expect(args.filter((arg) => arg === 'http,https,tcp,tls,crypto')).toHaveLength(2);
		expect(args.at(-1)).toBe('out.part');
	});

	it('only opens files when merging downloaded segments', () => {
		const args = ffmpegArguments({ video: 'video.m3u8', source: 'local', output: 'out.part' });
		expect(args.join(' ')).toContain(
			'-protocol_whitelist file -allowed_extensions ts -i video.m3u8 -map 0:v:0 -map 0:a:0?'
		);
		expect(args.join(' ')).not.toContain('http');
	});
});

describe('ffmpeg failures', () => {
	it('quotes the last line, or the exit code if there is none', () => {
		expect(failureDetail('first\nlast\n', 1)).toBe('last');
		expect(failureDetail(' \n', 187)).toBe('Code 187');
	});
});

describe('subtitles', () => {
	it('converts WebVTT to SubRip', () => {
		const vtt = `WEBVTT

STYLE
::cue { color: white }

1
00:00:01.000 --> 00:00:02.500 line:90%
<c.yellow>Hallo &amp; <i>willkommen</i></c>

00:03.000 --> 00:04.000
Zweite Zeile
`;
		expect(vttToSrt(vtt)).toBe(
			'1\n00:00:01,000 --> 00:00:02,500\nHallo & <i>willkommen</i>\n\n' +
				'2\n00:00:03,000 --> 00:00:04,000\nZweite Zeile\n'
		);
	});
});

describe('NFO', () => {
	const metadata = { title: 'Tom & <Jerry>', year: 2026, genre: '', plot: 'Zeile\u0000' };

	it('escapes text and leaves out empty fields', () => {
		const nfo = movieNfo(item(), metadata);
		expect(nfo).toContain('<title>Tom &amp; &lt;Jerry&gt;</title>');
		expect(nfo).toContain('<plot>Zeile</plot>');
		expect(nfo).toContain('<mpaa>FSK 6</mpaa>');
		expect(nfo).not.toContain('<genre>');
	});

	it('numbers episodes', () => {
		const nfo = episodeNfo(item(), metadata, 'Der Bergdoktor');
		expect(nfo).toContain('<season>2</season>');
		expect(nfo).toContain('<episode>3</episode>');
		expect(nfo).toContain('<aired>2026-01-15</aired>');
	});
});
