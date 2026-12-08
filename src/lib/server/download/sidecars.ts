/**
 * The files next to a downloaded video: subtitles, NFO files and posters. The video is
 * already in place at this point, so this is not interrupted by pausing, and a problem
 * here only leads to a warning.
 */
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { JobSeries, MediathekJob } from '../../shared/types.ts';
import { AppError, errorMessage } from '../errors.ts';
import { resolveInside } from '../paths.ts';
import { episodeNfo, movieNfo, tvShowNfo } from './nfo.ts';
import { vttToSrt } from './subtitles.ts';

const TIMEOUT_MS = 30_000;

interface Context {
	downloadDir: string;
	fetchImpl: typeof fetch;
}

type Attempt = (what: string, task: () => Promise<void>) => Promise<void>;

async function load(url: string, { fetchImpl }: Context): Promise<Response> {
	const response = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
	if (!response.ok) throw new AppError(`Fehler ${response.status}`, 502);
	return response;
}

async function saveImage(url: string | null, file: string, context: Context): Promise<void> {
	if (!url) return;
	const response = await load(url, context);
	await writeFile(file, Buffer.from(await response.arrayBuffer()));
}

async function writeFilmFiles(job: MediathekJob, base: string, context: Context, attempt: Attempt) {
	const poster = path.join(path.dirname(base), 'poster.jpg');
	await attempt('NFO-Datei', () =>
		writeFile(`${base}.nfo`, movieNfo(job.source.item, job.metadata), 'utf8')
	);
	await attempt('Poster', () => saveImage(job.source.item.posterUrl, poster, context));
}

async function writeEpisodeFiles(
	job: MediathekJob,
	series: JobSeries,
	base: string,
	context: Context,
	attempt: Attempt
) {
	await attempt('NFO-Datei', () =>
		writeFile(`${base}.nfo`, episodeNfo(job.source.item, job.metadata, series.title), 'utf8')
	);
	await attempt('Vorschaubild', () =>
		saveImage(job.source.item.posterUrl, `${base}-thumb.jpg`, context)
	);

	// The first two segments of an episode's target: library folder and series folder
	const show = job.target.split('/').slice(0, 2).join('/');
	const showDirectory = resolveInside(context.downloadDir, show);
	const showNfo = path.join(showDirectory, 'tvshow.nfo');
	const showPoster = path.join(showDirectory, 'poster.jpg');
	// A single episode knows nothing about its show; a later series download does
	if (series.description && !existsSync(showNfo)) {
		await attempt('tvshow.nfo', () =>
			writeFile(showNfo, tvShowNfo(series.title, series.description), 'utf8')
		);
	}
	if (!existsSync(showPoster)) {
		await attempt('Serienposter', () => saveImage(series.posterUrl, showPoster, context));
	}
}

/** Returns what could not be saved, as warnings for the user. */
export async function writeSidecars(
	job: MediathekJob,
	video: string,
	captionsUrl: string | null,
	context: Context
): Promise<string[]> {
	const base = video.slice(0, -path.extname(video).length);
	const warnings: string[] = [];
	const attempt: Attempt = async (what, task) => {
		try {
			await task();
		} catch (error) {
			warnings.push(`${what} nicht gespeichert (${errorMessage(error)}).`);
		}
	};

	if (job.source.options.subtitles) {
		if (!captionsUrl) warnings.push('Keine Untertitel verfügbar.');
		else {
			await attempt('Untertitel', async () => {
				const vtt = await (await load(captionsUrl, context)).text();
				await writeFile(`${base}.de.srt`, vttToSrt(vtt), 'utf8');
			});
		}
	}
	if (job.source.options.writeNfo) {
		if (job.series) await writeEpisodeFiles(job, job.series, base, context, attempt);
		else await writeFilmFiles(job, base, context, attempt);
	}
	return warnings;
}
