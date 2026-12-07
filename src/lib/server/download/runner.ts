/** Executes one job: resolve the stream, download it, then write the files next to it. */
import { existsSync } from 'node:fs';
import { mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { selectQuality } from '../../shared/quality.ts';
import type { AudioTrack, DownloadOptions, Job } from '../../shared/types.ts';
import { AppError } from '../errors.ts';
import { resolveInside } from '../paths.ts';
import type { AdaptiveTrack, ResolvedQuality, ResolvedStreams, Stream } from '../sources/source.ts';
import { hasTrack } from '../sources/streams.ts';
import { remux } from './ffmpeg.ts';
import { downloadRanged } from './ranged.ts';
import { downloadFiles, downloadSegments, loadPlaylists } from './segments.ts';
import { writeSidecars } from './sidecars.ts';
import { TRANSFER_SHARE, type TransferProgress } from './transfer.ts';
import { partPath, removeDirectory, removeWorkFiles, segmentDirectory } from './work-files.ts';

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

interface RunnerDependencies {
	streams: (itemId: string) => Promise<ResolvedStreams>;
	downloadDir: string;
	ffmpegPath: string;
	connections: number;
	fetchImpl?: typeof fetch;
	remux?: typeof remux;
}

interface Transfer {
	/** Identifies the chosen stream, so that only its own data is continued */
	key: string;
	durationSeconds: number | null;
	signal: AbortSignal;
	onProgress: (progress: TransferProgress) => void;
}

/** What direct files come as; jobs are planned as MP4 */
const FILE_EXTENSIONS = ['.mp4', '.webm'] as const;

const withExtension = (target: string, extension: (typeof FILE_EXTENSIONS)[number]) =>
	target.replace(/\.mp4$/, extension);

function chooseQuality(
	streams: ResolvedStreams,
	{ audio, quality }: DownloadOptions
): ResolvedQuality {
	const candidates = streams.qualities.filter((entry) => hasTrack(entry.stream, audio));
	if (audio === 'ad' && !candidates.length) {
		throw new AppError('Für diesen Titel gibt es keine Audiodeskription.');
	}
	return selectQuality(candidates, quality);
}

function trackOf<T>(tracks: Partial<Record<AudioTrack, T>>, audio: AudioTrack): T {
	const track = tracks[audio];
	if (!track) throw new AppError('Diese Tonspur gibt es in dieser Qualität nicht.');
	return track;
}

export function createRunner(dependencies: RunnerDependencies): JobRunner {
	const { downloadDir, ffmpegPath, connections } = dependencies;
	const fetchImpl = dependencies.fetchImpl ?? fetch;
	const merge = dependencies.remux ?? remux;

	/**
	 * Downloads the stream in parallel and lets ffmpeg merge it. Streams that cannot be
	 * split like this are downloaded by ffmpeg itself.
	 */
	async function downloadAdaptive(
		urls: AdaptiveTrack,
		file: string,
		{ key, durationSeconds, signal, onProgress }: Transfer
	): Promise<void> {
		const common = {
			ffmpegPath,
			output: partPath(file),
			language: urls.language,
			durationSeconds,
			signal
		};

		const playlists = await loadPlaylists(urls, signal, fetchImpl);
		if (!playlists) {
			await merge({ ...common, ...urls, source: 'network', onProgress });
			return;
		}

		const directory = segmentDirectory(file);
		const options = { key, connections, signal, onProgress, fetchImpl };
		const downloaded =
			playlists.kind === 'files'
				? await downloadFiles(playlists, directory, options)
				: await downloadSegments(playlists, directory, options);
		const whileMerging: TransferProgress = {
			downloadedBytes: downloaded.bytes,
			totalBytes: downloaded.bytes,
			fraction: TRANSFER_SHARE,
			resumable: true
		};
		await merge({
			...common,
			video: downloaded.video,
			audio: downloaded.audio,
			source: playlists.kind === 'files' ? 'files' : 'local',
			cwd: directory,
			onProgress: () => onProgress(whileMerging)
		});
	}

	/** Fills the part file. */
	async function download(
		stream: Stream,
		audio: AudioTrack,
		file: string,
		transfer: Transfer
	): Promise<{ originalAudio: boolean }> {
		if (stream.kind === 'file') {
			const { signal, onProgress } = transfer;
			const url = trackOf(stream.urls, audio);
			await downloadRanged(url, partPath(file), { connections, signal, onProgress, fetchImpl });
			return { originalAudio: false };
		}
		const urls = trackOf(stream.tracks, audio);
		await downloadAdaptive(urls, file, transfer);
		return { originalAudio: urls.language !== undefined };
	}

	/** Where the video goes. Fails if something is there that must be kept. */
	async function prepareTarget(job: Job, stream: Stream) {
		const target =
			stream.kind === 'file' ? withExtension(job.target, stream.extension) : job.target;
		const file = resolveInside(downloadDir, target);
		if (!job.overwrite && existsSync(file)) {
			throw new AppError(`Die Datei existiert bereits: ${target}`, 409);
		}
		await mkdir(path.dirname(file), { recursive: true });
		return { target, file };
	}

	return {
		async run(job, signal, onProgress) {
			const streams = await dependencies.streams(job.item.id);
			signal.throwIfAborted();

			const quality = chooseQuality(streams, job.options);
			const { target, file } = await prepareTarget(job, quality.stream);
			const { originalAudio } = await download(quality.stream, job.options.audio, file, {
				key: `${quality.id}/${job.options.audio}`,
				durationSeconds: streams.durationSeconds,
				signal,
				onProgress
			});
			signal.throwIfAborted();
			await rename(partPath(file), file);
			// The video is complete; leftovers must not fail the job
			await removeDirectory(segmentDirectory(file)).catch((error) =>
				console.error('Cannot remove downloaded segments:', error)
			);

			const warnings = await writeSidecars(job, file, streams.captionsUrl, {
				downloadDir,
				fetchImpl
			});
			if (originalAudio && !job.options.subtitles) {
				warnings.unshift('Nur Originalton, ohne deutsche Untertitel gespeichert.');
			}
			return { target, resolvedQuality: quality.id, warning: warnings.join(' ') || null };
		},

		async discard(job) {
			for (const extension of FILE_EXTENSIONS) {
				await removeWorkFiles(resolveInside(downloadDir, withExtension(job.target, extension)));
			}
		}
	};
}
