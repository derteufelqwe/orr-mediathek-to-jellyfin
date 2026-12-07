/** The episodes of a show: season by season where the ARD knows seasons. */
import { MAX_SERIES_EPISODES } from '../../../shared/limits.ts';
import { groupSeasons } from '../../../shared/seasons.ts';
import { splitItemKey } from '../../../shared/sources.ts';
import type { MediaItem, SeriesDetail } from '../../../shared/types.ts';
import { mapLimited } from '../../map-limited.ts';
import { uniqueById, withSeries } from '../items.ts';
import type { ArdClient } from './client.ts';
import { dropVariants, mapShow, mapTeaser, productionYear, synopsisText } from './mappers.ts';
import type { RawGrouping, RawItemPage, RawTeaser, RawTeaserList } from './raw-types.ts';

const PAGE_SIZE = 100;
const MAX_PAGES = MAX_SERIES_EPISODES / PAGE_SIZE;
/** Descriptions take a request per episode, so very long series do without */
const MAX_DESCRIBED = 100;

const assetPath = (id: string, page: number, season: number | null) =>
	`/page-gateway/widgets/ard/asset/${id}?pageNumber=${page}&pageSize=${PAGE_SIZE}` +
	(season === null ? '' : `&seasoned=true&seasonNumber=${season}`);

async function allTeasers(
	client: ArdClient,
	id: string,
	season: number | null,
	first?: RawTeaserList
): Promise<RawTeaser[]> {
	const teasers: RawTeaser[] = [];
	for (let page = 0; page < MAX_PAGES; page++) {
		const list =
			(page === 0 && first) || (await client.getJson<RawTeaserList>(assetPath(id, page, season)));
		teasers.push(...(list.teasers ?? []));
		if ((page + 1) * PAGE_SIZE >= (list.pagination?.totalElements ?? 0)) break;
	}
	return teasers;
}

/** Lists of a season know which one it is, even where the titles do not say it. */
function inSeason(item: MediaItem, season: number): MediaItem {
	const episode = item.episode ?? (Number(/^Folge (\d+)\b/.exec(item.title)?.[1]) || null);
	return { ...item, season: item.season ?? season, episode };
}

async function episodes(client: ArdClient, id: string): Promise<MediaItem[]> {
	const first = await client.getJson<RawTeaserList>(assetPath(id, 0, null));
	const seasons = (
		first.teasers?.find((teaser) => teaser.show?.availableSeasons)?.show?.availableSeasons ?? []
	)
		.map(Number)
		.filter(Number.isInteger);

	const items = seasons.length
		? (
				await mapLimited(seasons, async (season) =>
					(await allTeasers(client, id, season)).flatMap((teaser) => {
						const item = mapTeaser(teaser);
						return item ? [inSeason(item, season)] : [];
					})
				)
			).flat()
		: (await allTeasers(client, id, null, first)).flatMap((teaser) => mapTeaser(teaser) ?? []);

	// Trailers and other extras are not episodes
	const videos = dropVariants(items.filter((item) => item.type !== 'clip'));
	return uniqueById(videos);
}

/** The lists have no descriptions; the pages of the episodes do. */
async function describe(client: ArdClient, items: MediaItem[]): Promise<MediaItem[]> {
	if (items.length > MAX_DESCRIBED) return items;
	return mapLimited(items, async (item) => {
		const { nativeId: id } = splitItemKey(item.id);
		const page = await client
			.getJson<RawItemPage>(`/page-gateway/pages/ard/item/${id}?devicetype=pc&embedded=false`)
			.catch(() => null);
		const description = synopsisText(page?.widgets?.[0]?.synopsis ?? '');
		return description ? { ...item, description, year: productionYear(description) } : item;
	});
}

export async function buildSeries(
	client: ArdClient,
	id: string
): Promise<SeriesDetail & { single: boolean }> {
	const grouping = await client.getJson<RawGrouping>(
		`/page-gateway/pages/ard/grouping/${id}?embedded=true`
	);
	const series = mapShow(grouping, id);
	const list = await describe(client, await episodes(client, id));
	const own = list.map((item) => (item.type === 'episode' ? withSeries(item, series) : item));
	return { series, seasons: groupSeasons(own), single: grouping.coreAssetType === 'SINGLE' };
}
