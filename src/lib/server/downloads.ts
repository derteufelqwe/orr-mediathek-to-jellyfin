/**
 * Turns a download request from the browser into queue jobs. Item details come from
 * the source, never from the request; names are checked with the same rules the dialogs preview.
 */
import { nameProblem, planSeries, singleTarget } from '../shared/naming.ts';
import { allEpisodes } from '../shared/seasons.ts';
import type {
	JobSeries,
	JobSpec,
	LibraryFolders,
	MediaItem,
	Metadata,
	SeriesDownloadRequest,
	SingleDownloadRequest
} from '../shared/types.ts';
import type { Catalog } from './catalog.ts';
import { AppError } from './errors.ts';
import type { Library } from './library.ts';
import type { Pipeline } from './pipeline/pipeline.ts';

export interface DownloadServices {
	catalog: Pick<Catalog, 'video' | 'series'>;
	pipeline: Pick<Pipeline, 'add' | 'pendingItemIds'>;
	library: Pick<Library, 'existingIds'>;
	folders: LibraryFolders;
}

/** A single episode only knows the title of its series. */
const jobSeries = (title: string, series?: MediaItem): JobSeries => ({
	title,
	description: series?.description ?? '',
	posterUrl: series?.posterUrl ?? null
});

const episodeMetadata = (episode: MediaItem): Metadata => ({
	title: episode.title,
	year: episode.year,
	genre: episode.genre ?? '',
	plot: episode.description
});

export async function queueSingle(
	{ catalog, pipeline, folders }: DownloadServices,
	request: SingleDownloadRequest
): Promise<number> {
	const problem = nameProblem(request.fileName);
	if (problem) throw new AppError(`Dateiname: ${problem}`);

	const item = await catalog.video(request.itemId);
	const seriesTitle = request.folder === 'shows' ? item.seriesTitle : null;
	pipeline.add([
		{
			source: { kind: 'mediathek', item, options: request.options },
			batchId: null,
			target: singleTarget(item, folders, request.folder, request.fileName),
			metadata: request.metadata,
			series: seriesTitle ? jobSeries(seriesTitle) : null,
			overwrite: false
		}
	]);
	return 1;
}

export async function queueSeries(
	{ catalog, pipeline, library, folders }: DownloadServices,
	request: SeriesDownloadRequest
): Promise<number> {
	const { series, seasons } = await catalog.series(request.seriesId);
	const wanted = new Set(request.episodeIds);
	const episodes = allEpisodes(seasons).filter((item) => wanted.has(item.id));
	const plan = planSeries(episodes, request.naming, folders, {
		library: new Set(library.existingIds()),
		pending: pipeline.pendingItemIds()
	});
	if (plan.problem) throw new AppError(plan.problem);
	if (!plan.selected.length) throw new AppError('Es gibt keine Folge zu laden.');

	const batch = { id: crypto.randomUUID(), label: request.label };
	const jobs = plan.selected.map(({ episode, target, overwrite }): JobSpec => ({
		source: { kind: 'mediathek', item: episode, options: request.options },
		batchId: batch.id,
		target,
		metadata: episodeMetadata(episode),
		series: jobSeries(request.naming.seriesTitle, series),
		overwrite
	}));
	pipeline.add(jobs, batch);
	return jobs.length;
}
