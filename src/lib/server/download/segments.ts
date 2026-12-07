/**
 * Downloads an adaptive stream with several connections into a work directory, from which
 * ffmpeg merges it. A paused or interrupted download only fetches what is missing.
 * Either every segment becomes a file of its own, listed in a local playlist, or the
 * segments are pieces of one file, which is then downloaded as a whole.
 */
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { AppError, errorMessage } from '../errors.ts';
import {
	parseMediaPlaylist,
	parseSingleFilePlaylist,
	type HlsMedia,
	type SingleFile
} from '../hls.ts';
import {
	DEFAULT_MAX_ATTEMPTS,
	downloadRanged,
	stallGuard,
	type RangedOptions,
	type TransferProgress
} from './ranged.ts';

export interface SegmentPlaylists {
	kind: 'segments';
	video: HlsMedia;
	audio?: HlsMedia;
}

export interface FilePlaylists {
	kind: 'files';
	video: SingleFile;
	audio?: SingleFile;
}

export interface SegmentOptions extends RangedOptions {
	/** Identifies the stream: segments of another quality or track are not reused */
	key: string;
}

export interface SegmentResult {
	/** File names of the local playlists or files inside the work directory */
	video: string;
	audio?: string;
	bytes: number;
}

type Track = 'video' | 'audio';
const TRACKS: readonly Track[] = ['video', 'audio'];

interface Segment {
	url: string;
	file: string;
	start: number;
	duration: number;
}

export const segmentDirectory = (target: string): string =>
	path.join(path.dirname(target), `.${path.basename(target)}.segments`);

const segmentName = (track: Track, index: number) =>
	`${track}-${String(index).padStart(5, '0')}.ts`;

/** Returns null if the playlists can only be downloaded by ffmpeg. */
export async function loadPlaylists(
	urls: { video: string; audio?: string },
	signal: AbortSignal,
	fetchImpl: typeof fetch = fetch
): Promise<SegmentPlaylists | FilePlaylists | null> {
	const load = async (url: string) => {
		const response = await fetchImpl(url, {
			signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)])
		});
		if (!response.ok)
			throw new AppError(`Der Server antwortet mit Fehler ${response.status}.`, 502);
		return { text: await response.text(), url: response.url || url };
	};
	const video = await load(urls.video);
	const audio = urls.audio ? await load(urls.audio) : undefined;

	const read = <T>(parse: (text: string, url: string) => T | null) => {
		const picture = parse(video.text, video.url);
		const sound = audio ? parse(audio.text, audio.url) : undefined;
		return picture && sound !== null ? { video: picture, audio: sound } : null;
	};
	const segments = read(parseMediaPlaylist);
	if (segments) return { kind: 'segments', ...segments };
	const files = read(parseSingleFilePlaylist);
	return files ? { kind: 'files', ...files } : null;
}

export async function downloadFiles(
	playlists: FilePlaylists,
	directory: string,
	options: SegmentOptions
): Promise<SegmentResult> {
	const tracks = TRACKS.filter((track) => playlists[track]);
	await prepare(directory, {
		key: options.key,
		files: tracks.map((track) => playlists[track]!.bytes)
	});

	const totalBytes = tracks.reduce((sum, track) => sum + playlists[track]!.bytes, 0);
	const done: Record<Track, number> = { video: 0, audio: 0 };
	const report = () => {
		const downloadedBytes = done.video + done.audio;
		options.onProgress({
			downloadedBytes,
			totalBytes,
			// The rest is the merge
			fraction: Math.min(0.99, downloadedBytes / totalBytes),
			resumable: true
		});
	};
	for (const track of tracks) {
		const file = path.join(directory, `${track}.mp4`);
		done[track] = (await stat(file).catch(() => null))?.size ?? 0;
	}

	for (const track of tracks) {
		if (done[track]) continue;
		const file = path.join(directory, `${track}.mp4`);
		await downloadRanged(playlists[track]!.url, `${file}.part`, {
			...options,
			onProgress: (progress) => {
				done[track] = progress.downloadedBytes;
				report();
			}
		});
		await rename(`${file}.part`, file);
	}
	report();
	return {
		video: 'video.mp4',
		audio: playlists.audio ? 'audio.mp4' : undefined,
		bytes: done.video + done.audio
	};
}

export async function downloadSegments(
	playlists: SegmentPlaylists,
	directory: string,
	options: SegmentOptions
): Promise<SegmentResult> {
	const tracks = TRACKS.filter((track) => playlists[track]);
	await prepare(directory, {
		key: options.key,
		segments: tracks.map((track) => playlists[track]!.segments.length)
	});

	const queue = tracks
		.flatMap((track) => {
			let start = 0;
			return playlists[track]!.segments.map(({ url, duration }, index): Segment => {
				const segment = { url, duration, start, file: segmentName(track, index) };
				start += duration;
				return segment;
			});
		})
		// Video and audio advance together, which keeps the size estimate steady
		.sort((a, b) => a.start - b.start);

	const totalDuration = queue.reduce((sum, segment) => sum + segment.duration, 0);
	let downloadedBytes = 0;
	let finishedBytes = 0;
	let finishedDuration = 0;
	const finished = (segment: Segment, size: number) => {
		finishedBytes += size;
		finishedDuration += segment.duration;
	};
	const report = () => {
		const fraction = totalDuration ? finishedDuration / totalDuration : 0;
		const progress: TransferProgress = {
			downloadedBytes,
			totalBytes: fraction ? Math.round(finishedBytes / fraction) : null,
			// The rest is the merge
			fraction: Math.min(0.99, fraction),
			resumable: true
		};
		options.onProgress(progress);
	};

	const missing: Segment[] = [];
	for (const segment of queue) {
		const existing = await stat(path.join(directory, segment.file)).catch(() => null);
		if (existing) {
			downloadedBytes += existing.size;
			finished(segment, existing.size);
		} else missing.push(segment);
	}
	report();

	// One failing segment stops the others
	const failure = new AbortController();
	const signal = AbortSignal.any([options.signal, failure.signal]);
	const worker = async () => {
		for (let segment = missing.shift(); segment; segment = missing.shift()) {
			const size = await downloadSegment(
				segment.url,
				path.join(directory, segment.file),
				{ ...options, signal },
				(bytes) => {
					downloadedBytes += bytes;
					report();
				}
			);
			finished(segment, size);
			report();
		}
	};
	// Waits for every worker, so no file is still open when the caller continues
	await Promise.allSettled(
		Array.from({ length: Math.max(1, options.connections) }, () =>
			worker().catch((error) => {
				failure.abort(error);
				throw error;
			})
		)
	);
	options.signal.throwIfAborted();
	if (failure.signal.aborted) throw failure.signal.reason;

	for (const track of tracks) {
		await writeFile(
			path.join(directory, `${track}.m3u8`),
			localPlaylist(playlists[track]!, track),
			'utf8'
		);
	}
	return {
		video: 'video.m3u8',
		audio: playlists.audio ? 'audio.m3u8' : undefined,
		bytes: downloadedBytes
	};
}

/** Keeps the segments of an earlier attempt if they belong to this stream. */
async function prepare(
	directory: string,
	manifest: { key: string; segments?: number[]; files?: number[] }
) {
	const file = path.join(directory, 'manifest.json');
	const expected = JSON.stringify(manifest);
	if ((await readFile(file, 'utf8').catch(() => null)) === expected) return;

	await rm(directory, { recursive: true, force: true, maxRetries: 3 });
	await mkdir(directory, { recursive: true });
	// Jellyfin skips folders with this file, so a scan does not pick up segments
	await writeFile(path.join(directory, '.ignore'), '');
	await writeFile(file, expected);
}

/** Writes one segment under its final name only once it is complete. */
async function downloadSegment(
	url: string,
	file: string,
	options: RangedOptions,
	onBytes: (bytes: number) => void
): Promise<number> {
	const fetchImpl = options.fetchImpl ?? fetch;
	const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
	const temporary = `${file}.tmp`;

	for (let attempt = 1; ; attempt++) {
		options.signal.throwIfAborted();
		const guard = stallGuard(options.signal, options.stallTimeoutMs);
		let received = 0;
		try {
			const response = await fetchImpl(url, { signal: guard.signal });
			if (!response.ok || !response.body) {
				await response.body?.cancel();
				throw new Error(`Der Server antwortet mit Fehler ${response.status}.`);
			}
			const source = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream);
			source.on('data', (data: Buffer) => {
				guard.touch();
				received += data.length;
				onBytes(data.length);
			});
			await pipeline(source, createWriteStream(temporary), { signal: guard.signal });

			const length = Number(response.headers.get('content-length'));
			if (length && !response.headers.has('content-encoding') && received !== length) {
				throw new Error('Die Verbindung wurde vorzeitig beendet.');
			}
			await rename(temporary, file);
			return received;
		} catch (error) {
			// The next attempt starts this segment again
			onBytes(-received);
			options.signal.throwIfAborted();
			if (attempt >= maxAttempts) {
				throw new AppError(`Download abgebrochen: ${errorMessage(error)}`, 502, { cause: error });
			}
		} finally {
			guard.stop();
		}
	}
}

/** The original playlist with every segment address replaced by its local file. */
function localPlaylist({ lines }: HlsMedia, track: Track): string {
	let index = 0;
	return lines
		.map((line) => (line && !line.startsWith('#') ? segmentName(track, index++) : line))
		.join('\n');
}
