/**
 * ARTE's search takes only a term: no type, no filters, no sorting. Types are therefore
 * filtered here, reading a few of its pages so that one of ours is rarely empty.
 */
import type { MediaItem, SearchTerms, SearchType } from '../../../shared/types.ts';
import type { SourcePage } from '../source.ts';
import { PAGES, type ArteClient } from './client.ts';
import { mapTeaser } from './mappers.ts';
import type { RawContent, RawPage } from './raw-types.ts';

const PAGES_PER_CALL = 3;
const ENOUGH = 10;

const WANTED: Record<SearchType, (item: MediaItem) => boolean> = {
	all: () => true,
	series: (item) => item.type === 'series',
	video: (item) => item.type === 'film' || item.type === 'episode',
	clip: (item) => item.type === 'clip'
};

export const searchPath = (query: string): string =>
	`${PAGES}/pages/SEARCH/?${new URLSearchParams({ query })}`;

/** `page` counts from 1, as ARTE does */
export async function search(
	client: ArteClient,
	terms: SearchTerms,
	page: number
): Promise<SourcePage> {
	const first = (await client.getJson<RawPage>(searchPath(terms.q))).zones?.[0]?.content;
	const pages = first?.pagination?.pages ?? 1;
	const next = first?.pagination?.links?.next;

	const load = async (number: number): Promise<RawContent | undefined> => {
		if (number === 1) return first;
		if (!next) return undefined;
		// Later pages have an address of their own, which the first page gives
		const url = new URL(next);
		url.searchParams.set('page', String(number));
		return client.getJson<RawContent>(url.href);
	};

	const items: MediaItem[] = [];
	let seen = 0;
	let number = page;
	const last = Math.min(pages, page + (terms.type === 'all' ? 0 : PAGES_PER_CALL - 1));
	for (; number <= last && items.length < ENOUGH; number++) {
		const data = (await load(number))?.data ?? [];
		seen += data.length;
		items.push(...data.flatMap((teaser) => mapTeaser(teaser) ?? []).filter(WANTED[terms.type]));
		if (terms.type === 'all') {
			number++;
			break;
		}
	}

	const count = first?.pagination?.totalCount ?? seen;
	return {
		// Series lead, like the other sources
		items: items.sort((a, b) => Number(b.type === 'series') - Number(a.type === 'series')),
		total: terms.type === 'all' || !seen ? count : Math.round((count * items.length) / seen),
		nextPage: number <= pages ? number : null
	};
}
