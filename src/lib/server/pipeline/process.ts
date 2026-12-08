/** The second stage of every job: from the staging directory into the library. */
import { existsSync } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { replaceExtension } from '../../shared/naming.ts';
import type { Job, MediathekJob } from '../../shared/types.ts';
import type { JobReport, RunResult } from '../download/runner.ts';
import { writeSidecars } from '../download/sidecars.ts';
import type { TransferProgress } from '../download/transfer.ts';
import { partPath } from '../download/work-files.ts';
import { AppError } from '../errors.ts';
import { resolveInside } from '../paths.ts';
import type { Semaphore } from './semaphore.ts';
import { removeStaged, stagedFile } from './staging.ts';
import * as video from './transcode.ts';

export interface ProcessDependencies {
	libraryDir: string;
	stagingDir: string;
	ffmpegPath: string;
	ffprobePath: string;
	/** x265 uses all cores by itself, so transcodes take turns */
	transcoder: Semaphore;
	fetchImpl?: typeof fetch;
	probe?: typeof video.probe;
	transcode?: typeof video.transcode;
}

const isMediathek = (job: Job): job is MediathekJob => job.source.kind === 'mediathek';

export async function processStaged(
	job: Job,
	signal: AbortSignal,
	report: JobReport,
	dependencies: ProcessDependencies
): Promise<RunResult> {
	const { libraryDir, stagingDir, ffmpegPath } = dependencies;
	const input = stagedFile(stagingDir, job.target);
	if (!existsSync(input)) {
		// The next attempt has to fetch it again
		if (isMediathek(job)) report({ stage: 'download', progress: 0, resumable: false });
		throw new AppError('Die zwischengespeicherte Datei fehlt.');
	}

	const info = await (dependencies.probe ?? video.probe)(dependencies.ffprobePath, input, signal);
	const transcoded = video.needsTranscode(info.codec);
	const target = transcoded
		? replaceExtension(job.target, video.transcodedExtension(job.target))
		: job.target;
	const file = resolveInside(libraryDir, target);
	if (!job.overwrite && existsSync(file)) {
		throw new AppError(`Die Datei existiert bereits: ${target}`, 409);
	}
	report({ videoCodec: info.codec, transcoded });

	const onProgress = ({ fraction, downloadedBytes, totalBytes }: TransferProgress) =>
		report({ progress: fraction, downloadedBytes, totalBytes });
	const part = partPath(file);
	let release: (() => void) | undefined;
	try {
		if (transcoded) {
			report({ waiting: true });
			release = await dependencies.transcoder.acquire(signal);
			report({ waiting: false });
		}
		await mkdir(path.dirname(file), { recursive: true });
		if (transcoded) {
			await (dependencies.transcode ?? video.transcode)({
				ffmpegPath,
				input,
				output: part,
				target,
				info,
				signal,
				onProgress
			});
		} else {
			await video.copyWithProgress(input, part, signal, onProgress);
		}
		signal.throwIfAborted();
		await rename(part, file);
	} catch (error) {
		await rm(part, { force: true, maxRetries: 3 }).catch(() => {});
		throw error;
	} finally {
		release?.();
	}

	// The video is in the library; nothing from here on may fail the job
	const warnings = job.warning ? [job.warning] : [];
	if (isMediathek(job)) {
		const context = { downloadDir: libraryDir, fetchImpl: dependencies.fetchImpl ?? fetch };
		warnings.push(...(await writeSidecars({ ...job, target }, file, job.captionsUrl, context)));
	}
	await removeStaged(stagingDir, job.target).catch((error) =>
		console.error('Cannot remove staged video:', error)
	);
	const sizeBytes = await stat(file).then(
		({ size }) => size,
		() => 0
	);
	return { target, sizeBytes, warning: warnings.join(' ') || null };
}
