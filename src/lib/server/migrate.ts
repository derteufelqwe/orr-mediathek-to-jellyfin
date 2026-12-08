/**
 * Upgrades saved data: before there was more than one source, ids were bare ZDF ids, and
 * before there was a pipeline, every job was a download straight into the library.
 */
import { itemKey } from '../shared/sources.ts';
import type { DownloadOptions, Job, MediaItem } from '../shared/types.ts';

export const upgradeId = (id: string): string => (id.includes(':') ? id : itemKey('zdf', id));

export function upgradeItem(item: MediaItem): MediaItem {
	if (item.source) return item;
	return {
		...item,
		id: upgradeId(item.id),
		seriesId: item.seriesId && upgradeId(item.seriesId),
		source: 'zdf',
		pageUrl: null
	};
}

type SavedJob = Job | (Omit<Job, 'source'> & { item: MediaItem; options: DownloadOptions });

/** `legacy` says that the job's unfinished files are in the library, not in staging. */
export function upgradeJob(saved: SavedJob): { job: Job; legacy: boolean } {
	if ('source' in saved) {
		const { source } = saved;
		const job =
			source.kind === 'mediathek'
				? { ...saved, source: { ...source, item: upgradeItem(source.item) } }
				: saved;
		return { job, legacy: false };
	}
	const { item, options, ...rest } = saved;
	const unfinished = rest.state !== 'done';
	const job: Job = {
		...rest,
		source: { kind: 'mediathek', item: upgradeItem(item), options },
		stage: 'download',
		waiting: false,
		videoCodec: null,
		transcoded: null,
		captionsUrl: null,
		...(unfinished ? { progress: 0, downloadedBytes: 0, resumable: false } : {})
	};
	return { job, legacy: unfinished };
}
