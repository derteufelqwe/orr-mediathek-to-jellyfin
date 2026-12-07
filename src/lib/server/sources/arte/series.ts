/**
 * A collection page lists a series in one zone per season, or all of its videos in one
 * zone. A magazine's further zones sort the same videos by topic.
 */
import type { MediaItem, SeriesDetail } from '../../../shared/types.ts';
import { AppError } from '../../errors.ts';
import { groupSeasons } from '../seasons.ts';
import { PAGES, type ArteClient } from './client.ts';
import { mapCollection, mapTeaser, seasonNumber, type Context } from './mappers.ts';
import type { RawContent, RawPage, RawTeaser, RawZone } from './raw-types.ts';

const MAX_EPISODES = 2000;

/** All entries of a zone, following its further pages */
async function entries(client: ArteClient, zone: RawZone): Promise<RawTeaser[]> {
	let content: RawContent | undefined = zone.content;
	const found = [...(content?.data ?? [])];
	while (found.length < MAX_EPISODES && content?.pagination?.links?.next) {
		content = await client.getJson<RawContent>(content.pagination.links.next);
		if (!content.data?.length) break;
		found.push(...content.data);
	}
	return found;
}

export async function buildSeries(client: ArteClient, id: string): Promise<SeriesDetail> {
	const page = await client.getJson<RawPage>(`${PAGES}/collections/${id}`);
	const zones = page.zones ?? [];
	const zonesOf = (name: string) => zones.filter((zone) => zone.code?.startsWith(name));

	const own = zonesOf('collection_content')[0]?.content?.data?.[0];
	if (!own) throw new AppError('Zu diesem Eintrag gibt es kein Video.', 404);
	const series = mapCollection(
		{ ...own, fullDescription: own.fullDescription || page.metadata?.description },
		id
	);

	const magazine = own.kind?.code === 'MAGAZINE';
	const subcollections = zonesOf('collection_subcollection');
	const seasons = own.kind?.code === 'TV_SERIES' ? subcollections : [];
	let lists = seasons.length ? seasons : zonesOf('collection_videos');
	if (!lists.some((zone) => zone.content?.data?.length)) lists = subcollections;

	const episodes = new Map<string, MediaItem>();
	for (const [index, zone] of lists.entries()) {
		const context: Context = {
			series: { id, title: series.title, magazine },
			season: seasons.length ? (seasonNumber(zone.title ?? '') ?? index + 1) : null
		};
		for (const teaser of await entries(client, zone)) {
			if (teaser.kind?.code !== 'SHOW') continue;
			const item = mapTeaser(teaser, context);
			if (item && !episodes.has(item.id)) episodes.set(item.id, item);
		}
	}
	if (!episodes.size) throw new AppError('Zu diesem Eintrag gibt es kein Video.', 404);

	return { series, seasons: groupSeasons([...episodes.values()]) };
}
