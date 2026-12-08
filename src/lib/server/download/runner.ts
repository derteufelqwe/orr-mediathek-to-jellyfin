/**
 * Executes one job: bring the video to the staging directory (downloaded from its source,
 * or received from the browser), then process it into the library.
 */
import { existsSync } from 'node:fs';
import { mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { replaceExtension, VIDEO_EXTENSIONS } from '../../shared/naming.ts';
import { selectQuality } from '../../shared/quality.ts';
import type { AudioTrack, DownloadOptions, Job, MediathekJob } from '../../shared/types.ts';
import { AppError } from '../errors.ts';
import { resolveInside } from '../paths.ts';
import { processStaged, type ProcessDependencies } from '../pipeline/process.ts';
import { removeStaged, stagedFile } from '../pipeline/staging.ts';
import type { UploadReceiver } from '../pipeline/uploads.ts';
import type { AdaptiveTrack, ResolvedQuality, ResolvedStreams, Stream } from '../sources/source.ts';
import { hasTrack } from '../sources/streams.ts';
import { remux } from './ffmpeg.ts';
import { downloadRanged } from './ranged.ts';
import { downloadFiles, downloadSegments, loadPlaylists } from './segments.ts';
import { TRANSFER_SHARE, type TransferProgress } from './transfer.ts';
import { partPath, removeDirectory, removeWorkFiles, segmentDirectory } from './work-files.ts';

export interface RunResult {
	/** May differ from the job's target in its extension */
	target: string;
	sizeBytes: number;
	warning: string | null;
}

/** What a running job tells about itself */
export type JobReport = (
	update: Partial<
		Pick<
			Job,
			| 'stage'
			| 'waiting'
			| 'target'
			| 'progress'
			| 'downloadedBytes'
			| 'totalBytes'
			| 'resumable'
			| 'resolvedQuality'
			| 'videoCodec'
			| 'transcoded'
			| 'captionsUrl'
			| 'warning'
		>
	>
) => void;

export interface JobRunner {
	/** `report` changes the job, so the runner sees its own updates in it. */
	run(job: Job, signal: AbortSignal, report: JobReport): Promise<RunResult>;
	/** Removes unfinished files of a job that will not be continued. */
	discard(job: Job): Promise<void>;
}

interface RunnerDependencies extends ProcessDependencies {
	streams: (itemId: string) => Promise<ResolvedStreams>;
	connections: number;
	uploads: Pick<UploadReceiver, 'receive'>;
	remux?: typeof remux;
}

interface Transfer {
	/** Identifies the chosen stream, so that only its own data is continued */
	key: string;
	durationSeconds: number | null;
	signal: AbortSignal;
	onProgress: (progress: TransferProgress) => void;
}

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
	const { libraryDir, stagingDir, ffmpegPath, connections } = dependencies;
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

	/** Downloads the video of a Mediathek job to the staging directory. */
	async function fetchVideo(job: MediathekJob, signal: AbortSignal, report: JobReport) {
		const { item, options } = job.source;
		const streams = await dependencies.streams(item.id);
		signal.throwIfAborted();

		const quality = chooseQuality(streams, options);
		const target =
			quality.stream.kind === 'file'
				? replaceExtension(job.target, quality.stream.extension)
				: job.target;
		// Better to fail now than after the download
		if (!job.overwrite && existsSync(resolveInside(libraryDir, target))) {
			throw new AppError(`Die Datei existiert bereits: ${target}`, 409);
		}
		const file = stagedFile(stagingDir, target);
		await mkdir(path.dirname(file), { recursive: true });

		const { originalAudio } = await download(quality.stream, options.audio, file, {
			key: `${quality.id}/${options.audio}`,
			durationSeconds: streams.durationSeconds,
			signal,
			onProgress: ({ fraction, downloadedBytes, totalBytes, resumable }) =>
				report({ progress: fraction, downloadedBytes, totalBytes, resumable })
		});
		signal.throwIfAborted();
		await rename(partPath(file), file);
		// The video is complete; leftovers must not fail the job
		await removeDirectory(segmentDirectory(file)).catch((error) =>
			console.error('Cannot remove downloaded segments:', error)
		);
		report({
			target,
			resolvedQuality: quality.id,
			captionsUrl: streams.captionsUrl,
			warning:
				originalAudio && !options.subtitles
					? 'Nur Originalton, ohne deutsche Untertitel gespeichert.'
					: null
		});
	}

	/** Waits for the browser to send the file of an upload job. */
	async function receiveVideo(job: Job, size: number, signal: AbortSignal, report: JobReport) {
		const file = stagedFile(stagingDir, job.target);
		let waiting = true;
		report({ waiting, progress: 0, downloadedBytes: 0, totalBytes: size });
		// Nothing may be awaited before this: the browser sends as soon as the job is active
		await dependencies.uploads.receive(
			job.id,
			file,
			size,
			signal,
			({ fraction, downloadedBytes }) => {
				if (waiting) report({ waiting: (waiting = false) });
				report({ progress: fraction, downloadedBytes });
			}
		);
	}

	return {
		async run(job, signal, report) {
			if (job.stage !== 'process') {
				if (job.source.kind === 'upload') {
					await receiveVideo(job, job.source.size, signal, report);
				} else {
					await fetchVideo(job as MediathekJob, signal, report);
				}
				// Recorded even if a pause came in just now: the file does not have to come again
				report({
					stage: 'process',
					waiting: false,
					progress: 0,
					downloadedBytes: 0,
					totalBytes: null,
					resumable: false
				});
				signal.throwIfAborted();
			}
			return processStaged(job, signal, report, dependencies);
		},

		async discard(job) {
			await removeStaged(stagingDir, job.target);
			// Processing writes a part file into the library
			for (const extension of VIDEO_EXTENSIONS) {
				await removeWorkFiles(resolveInside(libraryDir, replaceExtension(job.target, extension)));
			}
		}
	};
}
