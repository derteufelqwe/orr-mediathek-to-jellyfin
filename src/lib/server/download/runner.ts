/** Executes one job: resolve the stream, download it, then write the files next to it. */
import { existsSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { selectQuality } from '../../shared/quality.ts';
import type { AudioTrack, Job } from '../../shared/types.ts';
import { AppError, errorMessage } from '../errors.ts';
import { resolveInside } from '../paths.ts';
import type { ResolvedQuality, ResolvedStreams } from '../zdf/streams.ts';
import { remuxHls } from './ffmpeg.ts';
import { episodeNfo, movieNfo, tvShowNfo } from './nfo.ts';
import { downloadRanged, partStatePath, type TransferProgress } from './ranged.ts';
import { downloadSegments, loadPlaylists, segmentDirectory } from './segments.ts';
import { vttToSrt } from './subtitles.ts';

export interface RunResult {
	/** May differ from the job's target if the stream is not an MP4 */
	target: string;
	resolvedQuality: string;
	warning: string | null;
}

export interface JobRunner {
	run(
		job: Job,
		signal: AbortSignal,
		onProgress: (progress: TransferProgress) => void
	): Promise<RunResult>;
	/** Removes unfinished files of a job that will not be continued. */
	discard(job: Job): Promise<void>;
}

export interface RunnerDependencies {
	streams: (itemId: string) => Promise<ResolvedStreams>;
	downloadDir: string;
	ffmpegPath: string;
	connections: number;
	fetchImpl?: typeof fetch;
	remux?: typeof remuxHls;
}

const partPathOf = (file: string) => `${file}.part`;

const removeDirectory = (directory: string) =>
	rm(directory, { recursive: true, force: true, maxRetries: 3 });

const hasAudio = (quality: ResolvedQuality, audio: AudioTrack): boolean => {
	if (audio === 'main') return true;
	const { source } = quality;
	return Boolean(source.kind === 'hls' ? source.audioUrls[audio] : source.urls[audio]);
};

export function createRunner(dependencies: RunnerDependencies): JobRunner {
	const { downloadDir, ffmpegPath, connections } = dependencies;
	const fetchImpl = dependencies.fetchImpl ?? fetch;
	const remux = dependencies.remux ?? remuxHls;

	/**
	 * Downloads the segments in parallel and lets ffmpeg merge them. Streams that cannot
	 * be split like this are downloaded by ffmpeg itself.
	 */
	async function downloadAdaptive(options: {
		urls: { video: string; audio?: string };
		file: string;
		key: string;
		durationSeconds: number | null;
		signal: AbortSignal;
		onProgress: (progress: TransferProgress) => void;
	}): Promise<void> {
		const { urls, file, key, durationSeconds, signal, onProgress } = options;
		const merge = { ffmpegPath, output: partPathOf(file), durationSeconds, signal };

		const playlists = await loadPlaylists(urls, signal, fetchImpl);
		if (!playlists) {
			await remux({ ...merge, ...urls, source: 'network', onProgress });
			return;
		}

		const directory = segmentDirectory(file);
		const segments = await downloadSegments(playlists, directory, {
			key,
			connections,
			signal,
			onProgress,
			fetchImpl
		});
		const merging: TransferProgress = {
			downloadedBytes: segments.bytes,
			totalBytes: segments.bytes,
			fraction: 0.99,
			resumable: true
		};
		await remux({
			...merge,
			video: segments.video,
			audio: segments.audio,
			source: 'local',
			cwd: directory,
			onProgress: () => onProgress(merging)
		});
	}

	async function fetchOk(url: string): Promise<Response> {
		const response = await fetchImpl(url, { signal: AbortSignal.timeout(30_000) });
		if (!response.ok) throw new Error(`Fehler ${response.status}`);
		return response;
	}

	async function saveImage(url: string | null, file: string) {
		if (!url) return;
		const response = await fetchOk(url);
		await writeFile(file, Buffer.from(await response.arrayBuffer()));
	}

	/**
	 * Subtitles, NFO files and posters. The video is already in place at this point, so
	 * this is not interrupted by pausing and problems here do not fail the job.
	 */
	async function writeSidecars(
		job: Job,
		video: string,
		captionsUrl: string | null
	): Promise<string | null> {
		const directory = path.dirname(video);
		const base = video.slice(0, -path.extname(video).length);
		const warnings: string[] = [];
		const attempt = async (what: string, task: () => Promise<void>) => {
			try {
				await task();
			} catch (error) {
				warnings.push(`${what} nicht gespeichert (${errorMessage(error)}).`);
			}
		};

		if (job.options.subtitles) {
			if (!captionsUrl) warnings.push('Keine Untertitel verfügbar.');
			else {
				await attempt('Untertitel', async () => {
					const vtt = await (await fetchOk(captionsUrl)).text();
					await writeFile(`${base}.de.srt`, vttToSrt(vtt), 'utf8');
				});
			}
		}

		if (!job.options.writeNfo) return warnings.join(' ') || null;

		const { item, metadata, series } = job;
		if (!series) {
			await attempt('NFO-Datei', () => writeFile(`${base}.nfo`, movieNfo(item, metadata), 'utf8'));
			await attempt('Poster', () => saveImage(item.posterUrl, path.join(directory, 'poster.jpg')));
		} else {
			await attempt('NFO-Datei', () =>
				writeFile(`${base}.nfo`, episodeNfo(item, metadata, series.title), 'utf8')
			);
			await attempt('Vorschaubild', () => saveImage(item.posterUrl, `${base}-thumb.jpg`));

			// The first two segments of an episode's target: library folder and series folder
			const show = job.target.split('/').slice(0, 2).join('/');
			const showDirectory = resolveInside(downloadDir, show);
			const showNfo = path.join(showDirectory, 'tvshow.nfo');
			const showPoster = path.join(showDirectory, 'poster.jpg');
			// A single episode knows nothing about its show; a later series download does
			if (series.description && !existsSync(showNfo)) {
				await attempt('tvshow.nfo', () =>
					writeFile(showNfo, tvShowNfo(series.title, series.description), 'utf8')
				);
			}
			if (!existsSync(showPoster)) {
				await attempt('Serienposter', () => saveImage(series.posterUrl, showPoster));
			}
		}
		return warnings.join(' ') || null;
	}

	return {
		async run(job, signal, onProgress) {
			const streams = await dependencies.streams(job.item.id);
			signal.throwIfAborted();

			const candidates = streams.qualities.filter((entry) => hasAudio(entry, job.options.audio));
			if (job.options.audio === 'ad' && !candidates.length) {
				throw new AppError('Für diesen Titel gibt es keine Audiodeskription.');
			}
			const quality = selectQuality(candidates, job.options.quality);
			const { source } = quality;

			const target =
				source.kind === 'file' && source.extension !== '.mp4'
					? job.target.replace(/\.mp4$/, source.extension)
					: job.target;
			const file = resolveInside(downloadDir, target);
			if (!job.overwrite && existsSync(file)) {
				throw new AppError(`Die Datei existiert bereits: ${target}`, 409);
			}
			await mkdir(path.dirname(file), { recursive: true });
			const part = partPathOf(file);

			if (source.kind === 'hls') {
				await downloadAdaptive({
					urls: { video: source.videoUrl, audio: source.audioUrls[job.options.audio] },
					file,
					key: `${quality.id}/${job.options.audio}`,
					durationSeconds: streams.durationSeconds,
					signal,
					onProgress
				});
			} else {
				const url = source.urls[job.options.audio];
				if (!url) throw new AppError('Diese Tonspur gibt es in dieser Qualität nicht.');
				await downloadRanged(url, part, { connections, signal, onProgress, fetchImpl });
			}
			signal.throwIfAborted();
			await rename(part, file);
			// The video is complete; leftovers must not fail the job
			await removeDirectory(segmentDirectory(file)).catch((error) =>
				console.error('Cannot remove downloaded segments:', error)
			);

			const warning = await writeSidecars(job, file, streams.captionsUrl);
			return { target, resolvedQuality: quality.id, warning };
		},

		async discard(job) {
			for (const target of [job.target, job.target.replace(/\.mp4$/, '.webm')]) {
				const file = resolveInside(downloadDir, target);
				const part = partPathOf(file);
				await rm(part, { force: true });
				await rm(partStatePath(part), { force: true });
				await removeDirectory(segmentDirectory(file));
			}
		}
	};
}
