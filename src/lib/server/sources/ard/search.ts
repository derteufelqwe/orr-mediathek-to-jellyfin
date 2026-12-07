import type { MediaItem, SearchTerms, SearchType } from '../../../shared/types.ts';
import { sameTitle, uniqueById } from '../items.ts';
import type { SourcePage } from '../source.ts';
import type { ArdClient } from './client.ts';
import { dropVariants, mapShow, mapTeaser, showId } from './mappers.ts';
import type { RawTeaser, RawTeaserList } from './raw-types.ts';

/** Shows and videos are two searches. Next to videos, only a few shows are wanted. */
type Kind = 'shows' | 'vods';

const VIDEO_PAGE_SIZE = 24;
const SHOWS_NEXT_TO_VIDEOS = 6;

/** The ARD has no search for clips, so `clip` is never asked of it */
const KINDS: Record<SearchType, Kind[]> = {
	all: ['shows', 'vods'],
	series: ['shows'],
	video: ['vods'],
	clip: ['shows', 'vods']
};

const pageSize = (kind: Kind, terms: SearchTerms) =>
	kind === 'shows' && terms.type === 'all' ? SHOWS_NEXT_TO_VIDEOS : VIDEO_PAGE_SIZE;

export function searchPath(kind: Kind, terms: SearchTerms, page: number): string {
	const params = new URLSearchParams({
		query: terms.q,
		pageNumber: String(page),
		pageSize: String(pageSize(kind, terms)),
		platform: 'MEDIA_THEK',
		sortingCriteria: terms.sort === 'date' ? 'DATE_DESC' : 'SCORE_DESC'
	});
	if (terms.audioDescription) params.set('audioDes', 'true');
	if (terms.subtitles) params.set('subtitle', 'true');
	return `/search-system/search/${kind}/ard?${params}`;
}

/** ZDF and ARTE titles are also listed here, but they come from their own sources. */
const isOwn = (teaser: RawTeaser) =>
	!['zdf', 'arte'].includes(teaser.publicationService?.partner ?? '');

const ownTeasers = (list: RawTeaserList | undefined) => (list?.teasers ?? []).filter(isOwn);

const longestTitle = (teaser: RawTeaser) =>
	teaser.longTitle ?? teaser.mediumTitle ?? teaser.shortTitle;

function showItem(teaser: RawTeaser): MediaItem[] {
	// A show of kind SINGLE is a film's page; the film itself is among the videos.
	// Livestreams and editorial pages are no shows at all.
	if (!teaser.id || teaser.type !== 'show' || teaser.coreAssetType === 'SINGLE') return [];
	return [mapShow({ ...teaser, title: longestTitle(teaser) }, teaser.id)];
}

/**
 * Big brands such as "Tatort" are listed as an editorial page instead of a show. The show
 * behind it is found through one of its videos.
 */
function brandShows(pages: RawTeaser[], videos: RawTeaser[]): MediaItem[] {
	return pages.flatMap((page) => {
		const title = longestTitle(page);
		const video = videos.find(
			({ show }) => show?.coreAssetType !== 'SINGLE' && sameTitle(show?.title, title)
		);
		const id = showId(video?.show);
		if (!video || !id) return [];
		const { binaryFeatures, publicationService } = video;
		return [mapShow({ title, images: page.images, binaryFeatures, publicationService }, id)];
	});
}

/** Shows named like the search term lead, loosely matching ones follow the videos */
function ranked(shows: MediaItem[], videos: MediaItem[], term: string): MediaItem[] {
	const wanted = term.toLowerCase();
	const named = (item: MediaItem) => item.title.toLowerCase().includes(wanted);
	return [...shows.filter(named), ...videos, ...shows.filter((item) => !named(item))];
}

const matchesFilters = (terms: SearchTerms) => (item: MediaItem) =>
	(!terms.audioDescription || item.hasAudioDescription) && (!terms.subtitles || item.hasSubtitles);

export async function search(
	client: ArdClient,
	terms: SearchTerms,
	page: number
): Promise<SourcePage> {
	const load = (kind: Kind) => client.getJson<RawTeaserList>(searchPath(kind, terms, page));
	const kinds = KINDS[terms.type];
	const answers = await Promise.all(kinds.map(async (kind) => ({ kind, ...(await load(kind)) })));
	const found = (kind: Kind) => ownTeasers(answers.find((answer) => answer.kind === kind));

	const pages = found('shows').filter((teaser) => teaser.type === 'editorialPage');
	// A search for series alone has no videos to look into yet
	const sample =
		pages.length && !kinds.includes('vods') ? ownTeasers(await load('vods')) : found('vods');
	const shows = uniqueById([...brandShows(pages, sample), ...found('shows').flatMap(showItem)]);

	let videos = dropVariants(found('vods').flatMap((teaser) => mapTeaser(teaser) ?? []));
	if (terms.type === 'video') videos = videos.filter((item) => item.type !== 'clip');

	const total = answers.reduce((sum, answer) => sum + (answer.pagination?.totalElements ?? 0), 0);
	const more = answers.some(
		({ kind, pagination }) => (page + 1) * pageSize(kind, terms) < (pagination?.totalElements ?? 0)
	);
	return {
		items: ranked(shows, videos, terms.q).filter(matchesFilters(terms)),
		total,
		nextPage: more ? page + 1 : null
	};
}
