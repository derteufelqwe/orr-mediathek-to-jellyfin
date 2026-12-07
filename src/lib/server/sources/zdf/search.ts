import type { MediaItem, SearchTerms, SearchType } from '../../../shared/types.ts';
import type { SourcePage } from '../source.ts';
import type { ZdfClient } from './client.ts';
import { isMovieBrandId, mapItem } from './mappers.ts';
import { RESULTS, TARGET, type RawResultList } from './raw-types.ts';

const PAGE_SIZE = 24;
/** How many results one request should deliver, and how far it reads ZDF for them */
const MIN_ITEMS = 12;
const MAX_PAGES = 4;

const CONTENT_TYPES: Record<SearchType, string> = {
	all: 'brand,episode,clip',
	series: 'brand',
	video: 'episode',
	clip: 'clip'
};

export function searchPath(query: SearchTerms, page: number): string {
	const params = new URLSearchParams({
		q: query.q,
		limit: String(PAGE_SIZE),
		page: String(page),
		contentTypes: CONTENT_TYPES[query.type]
	});
	// ZDF takes one attribute; if both are wanted the other one is filtered below
	if (query.audioDescription) params.set('attrs', 'AD');
	else if (query.subtitles) params.set('attrs', 'UT');
	if (query.sort === 'date') {
		params.set('sortBy', 'date');
		params.set('sortOrder', 'desc');
	}
	return `/search/documents?${params}`;
}

/** ARD and ARTE titles are also listed here, but they come from their own sources. */
const isMirror = (id: string | undefined) =>
	/^(page-video|collection-index-page)-(ard|ardkinder|artede)-/.test(id ?? '');

function usableItems(response: RawResultList, query: SearchTerms): MediaItem[] {
	return (response[RESULTS] ?? []).flatMap((hit) => {
		const target = hit[TARGET];
		const item = target && !isMirror(target.id) ? mapItem(target) : null;
		if (!item) return [];
		// A film has a landing page and a video; only the video is useful
		if (item.type === 'series' && isMovieBrandId(item.id)) return [];
		if (query.subtitles && !item.hasSubtitles) return [];
		return [item];
	});
}

/**
 * ZDF ranks all film landing pages before the films themselves, so a whole page can be
 * useless. Further pages are read until there is enough to show.
 */
export async function search(
	client: ZdfClient,
	query: SearchTerms,
	firstPage: number
): Promise<SourcePage> {
	const items: MediaItem[] = [];
	for (let page = firstPage; ; page++) {
		const response = await client.getJson<RawResultList>(searchPath(query, page));
		items.push(...usableItems(response, query));
		if (!response.next || items.length >= MIN_ITEMS || page - firstPage + 1 >= MAX_PAGES) {
			return {
				items,
				total: response.totalResultsCount ?? items.length,
				nextPage: response.next ? page + 1 : null
			};
		}
	}
}
