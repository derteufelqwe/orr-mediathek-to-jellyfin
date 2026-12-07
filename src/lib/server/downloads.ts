/**
 * Turns a download request from the browser into queue jobs. Item details come from
 * the source, never from the request; names are checked with the same rules the dialogs preview.
 */
import { nameProblem, planSeries, safeName, singleTarget } from '../shared/naming.ts';
import type {
	Job,
	LibraryFolders,
	MediaItem,
	SeriesDownloadRequest,
	SingleDownloadRequest
} from '../shared/types.ts';
import type { Catalog } from './catalog.ts';
import type { DownloadQueue, NewJob } from './download/queue.ts';
import { AppError } from './errors.ts';

export interface DownloadServices {
	catalog: Pick<Catalog, 'video' | 'series'>;
	queue: Pick<DownloadQueue, 'add' | 'pendingItemIds' | 'snapshot'>;
	folders: LibraryFolders;
}

const seriesOf = (item: MediaItem): Job['series'] =>
	item.seriesTitle
		? {
				title: item.seriesTitle,
				folder: safeName(item.seriesTitle),
				description: '',
				posterUrl: null
			}
		: null;

export async function queueSingle(
	{ catalog, queue, folders }: DownloadServices,
	request: SingleDownloadRequest
): Promise<number> {
	const problem = nameProblem(request.fileName);
	if (problem) throw new AppError(`Dateiname: ${problem}`);

	const item = await catalog.video(request.itemId);
	queue.add([
		{
			item,
			batchId: null,
			target: singleTarget(item, folders, request.folder, request.fileName),
			options: request.options,
			metadata: request.metadata,
			series: request.folder === 'shows' ? seriesOf(item) : null,
			overwrite: false
		}
	]);
	return 1;
}

export async function queueSeries(
	{ catalog, queue, folders }: DownloadServices,
	request: SeriesDownloadRequest
): Promise<number> {
	const { series, seasons } = await catalog.series(request.seriesId);
	const wanted = new Set(request.episodeIds);
	const episodes = seasons
		.flatMap((season) => season.episodes)
		.filter((item) => wanted.has(item.id));
	const plan = planSeries(episodes, request.naming, folders, {
		library: new Set(queue.snapshot().library),
		pending: queue.pendingItemIds()
	});
	if (plan.problem) throw new AppError(plan.problem);
	if (!plan.selected.length) throw new AppError('Es gibt keine Folge zu laden.');

	const batch = { id: crypto.randomUUID(), label: request.label };
	const jobs = plan.selected.map(({ episode, target, overwrite }): NewJob => ({
		item: episode,
		batchId: batch.id,
		target,
		options: request.options,
		metadata: {
			title: episode.title,
			year: episode.year,
			genre: episode.genre ?? '',
			plot: episode.description
		},
		series: {
			title: request.naming.seriesTitle,
			folder: request.naming.seriesFolder,
			description: series.description,
			posterUrl: series.posterUrl
		},
		overwrite
	}));
	queue.add(jobs, batch);
	return jobs.length;
}
