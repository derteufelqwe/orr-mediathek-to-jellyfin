/**
 * Downloads an adaptive stream with several connections into a work directory, from which
 * ffmpeg merges it. A paused or interrupted download only fetches what is missing.
 * Either every segment becomes a file of its own, listed in a local playlist, or the
 * segments are pieces of one file, which is then downloaded as a whole.
 */
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
	parseMediaPlaylist,
	parseSingleFilePlaylist,
	type HlsMedia,
	type SingleFile
} from '../hls.ts';
import { downloadRanged } from './ranged.ts';
import {
	cutOff,
	retrying,
	runAllOrAbort,
	serverError,
	transferFraction,
	writeBody,
	type TransferOptions,
	type TransferProgress
} from './transfer.ts';
import { partPath, removeDirectory } from './work-files.ts';

interface SegmentPlaylists {
	kind: 'segments';
	video: HlsMedia;
	audio?: HlsMedia;
}

interface FilePlaylists {
	kind: 'files';
	video: SingleFile;
	audio?: SingleFile;
}

export interface SegmentOptions extends TransferOptions {
	/** Identifies the stream: segments of another quality or track are not reused */
	key: string;
}

interface SegmentResult {
	/** File names of the local playlists or files inside the work directory */
	video: string;
	audio?: string;
	bytes: number;
}

type Track = 'video' | 'audio';

interface Segment {
	url: string;
	file: string;
	start: number;
	duration: number;
}

const PLAYLIST_TIMEOUT_MS = 30_000;

/** The tracks that are there; only some streams have separate audio */
function tracksOf<T>({ video, audio }: { video: T; audio?: T }): [Track, T][] {
	const tracks: [Track, T][] = [['video', video]];
	if (audio) tracks.push(['audio', audio]);
	return tracks;
}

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
			signal: AbortSignal.any([signal, AbortSignal.timeout(PLAYLIST_TIMEOUT_MS)])
		});
		if (!response.ok) throw serverError(response.status);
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
	const tracks = tracksOf<SingleFile>(playlists);
	await prepare(directory, { key: options.key, files: tracks.map(([, { bytes }]) => bytes) });

	const totalBytes = tracks.reduce((sum, [, { bytes }]) => sum + bytes, 0);
	const targets = tracks.map(([track, { url }]) => ({
		url,
		file: path.join(directory, `${track}.mp4`)
	}));
	// Per file, starting with what an earlier attempt finished
	const done = await Promise.all(
		targets.map(async ({ file }) => (await stat(file).catch(() => null))?.size ?? 0)
	);
	const downloaded = () => done.reduce((sum, bytes) => sum + bytes, 0);
	const report = () =>
		options.onProgress({
			downloadedBytes: downloaded(),
			totalBytes,
			fraction: transferFraction(downloaded() / totalBytes),
			resumable: true
		});

	for (const [index, { url, file }] of targets.entries()) {
		if (done[index]) continue;
		await downloadRanged(url, partPath(file), {
			...options,
			onProgress: (progress) => {
				done[index] = progress.downloadedBytes;
				report();
			}
		});
		await rename(partPath(file), file);
	}
	report();
	return {
		video: 'video.mp4',
		audio: playlists.audio ? 'audio.mp4' : undefined,
		bytes: downloaded()
	};
}

export async function downloadSegments(
	playlists: SegmentPlaylists,
	directory: string,
	options: SegmentOptions
): Promise<SegmentResult> {
	const tracks = tracksOf<HlsMedia>(playlists);
	await prepare(directory, {
		key: options.key,
		segments: tracks.map(([, { segments }]) => segments.length)
	});

	const queue = segmentQueue(tracks);
	const progress = new SegmentProgress(queue);
	const report = () => options.onProgress(progress.current());

	const missing: Segment[] = [];
	for (const segment of queue) {
		const existing = await stat(path.join(directory, segment.file)).catch(() => null);
		if (existing) {
			progress.received(existing.size);
			progress.finished(segment, existing.size);
		} else missing.push(segment);
	}
	report();

	await runAllOrAbort(missing, options.connections, options.signal, async (segment, signal) => {
		const file = path.join(directory, segment.file);
		const size = await downloadSegment(segment.url, file, { ...options, signal }, (bytes) => {
			progress.received(bytes);
			report();
		});
		progress.finished(segment, size);
		report();
	});

	for (const [track, media] of tracks) {
		const file = path.join(directory, `${track}.m3u8`);
		await writeFile(file, localPlaylist(media, track), 'utf8');
	}
	return {
		video: 'video.m3u8',
		audio: playlists.audio ? 'audio.m3u8' : undefined,
		bytes: progress.bytes
	};
}

/** Video and audio advance together, which keeps the size estimate steady. */
function segmentQueue(tracks: [Track, HlsMedia][]): Segment[] {
	return tracks
		.flatMap(([track, { segments }]) => {
			let start = 0;
			return segments.map(({ url, duration }, index): Segment => {
				const segment = { url, duration, start, file: segmentName(track, index) };
				start += duration;
				return segment;
			});
		})
		.sort((a, b) => a.start - b.start);
}

/** Counts bytes and playing time, from which the final size is estimated. */
class SegmentProgress {
	bytes = 0;
	readonly #totalDuration: number;
	#finishedBytes = 0;
	#finishedDuration = 0;

	constructor(queue: Segment[]) {
		this.#totalDuration = queue.reduce((sum, segment) => sum + segment.duration, 0);
	}

	received(bytes: number): void {
		this.bytes += bytes;
	}

	finished(segment: Segment, size: number): void {
		this.#finishedBytes += size;
		this.#finishedDuration += segment.duration;
	}

	current(): TransferProgress {
		const fraction = this.#totalDuration ? this.#finishedDuration / this.#totalDuration : 0;
		return {
			downloadedBytes: this.bytes,
			totalBytes: fraction ? Math.round(this.#finishedBytes / fraction) : null,
			fraction: transferFraction(fraction),
			resumable: true
		};
	}
}

/** Keeps the segments of an earlier attempt if they belong to this stream. */
async function prepare(
	directory: string,
	manifest: { key: string; segments?: number[]; files?: number[] }
) {
	const file = path.join(directory, 'manifest.json');
	const expected = JSON.stringify(manifest);
	if ((await readFile(file, 'utf8').catch(() => null)) === expected) return;

	await removeDirectory(directory);
	await mkdir(directory, { recursive: true });
	// Jellyfin skips folders with this file, so a scan does not pick up segments
	await writeFile(path.join(directory, '.ignore'), '');
	await writeFile(file, expected);
}

/** Writes one segment under its final name only once it is complete. */
async function downloadSegment(
	url: string,
	file: string,
	{ signal, fetchImpl = fetch }: TransferOptions,
	onBytes: (bytes: number) => void
): Promise<number> {
	const temporary = `${file}.tmp`;
	return retrying(signal, async (guard) => {
		let received = 0;
		try {
			const response = await fetchImpl(url, { signal: guard.signal });
			if (!response.ok || !response.body) {
				await response.body?.cancel();
				throw serverError(response.status);
			}
			await writeBody(response.body, temporary, guard.signal, (bytes) => {
				guard.touch();
				received += bytes;
				onBytes(bytes);
			});

			const length = Number(response.headers.get('content-length'));
			if (length && !response.headers.has('content-encoding') && received !== length) {
				throw cutOff();
			}
			await rename(temporary, file);
			return received;
		} catch (error) {
			// The next attempt starts this segment again
			onBytes(-received);
			throw error;
		}
	});
}

/** The original playlist with every segment address replaced by its local file. */
function localPlaylist({ lines }: HlsMedia, track: Track): string {
	let index = 0;
	return lines
		.map((line) => (line && !line.startsWith('#') ? segmentName(track, index++) : line))
		.join('\n');
}
