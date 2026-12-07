import type { MediaItem, SearchTerms } from '../../../shared/types.ts';
import type { SourcePage } from '../source.ts';
import type { ArdClient } from './client.ts';
import { dropVariants, mapShow, mapTeaser, showId } from './mappers.ts';
import type { RawTeaser, RawTeaserList } from './raw-types.ts';

/** Shows and videos are two searches. Next to videos, only a few shows are wanted. */
type Kind = 'shows' | 'vods';

const VIDEO_PAGE_SIZE = 24;
const SHOWS_NEXT_TO_VIDEOS = 6;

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

function showItem(teaser: RawTeaser): MediaItem[] {
	// A show of kind SINGLE is a film's page; the film itself is among the videos.
	// Livestreams and editorial pages are no shows at all.
	if (!teaser.id || teaser.type !== 'show' || teaser.coreAssetType === 'SINGLE') return [];
	const title = teaser.longTitle ?? teaser.mediumTitle ?? teaser.shortTitle;
	return [mapShow({ ...teaser, title }, teaser.id)];
}

/**
 * Big brands such as "Tatort" are listed as an editorial page instead of a show. The show
 * behind it is found through one of its videos.
 */
function brandShows(pages: RawTeaser[], videos: RawTeaser[]): MediaItem[] {
	return pages.flatMap((page) => {
		const title = page.longTitle ?? page.mediumTitle ?? page.shortTitle;
		const video = videos.find(
			({ show }) =>
				show?.coreAssetType !== 'SINGLE' && show?.title?.toLowerCase() === title?.toLowerCase()
		);
		const id = showId(video?.show);
		if (!video || !id) return [];
		const { binaryFeatures, publicationService } = video;
		return [mapShow({ title, images: page.images, binaryFeatures, publicationService }, id)];
	});
}

export async function search(
	client: ArdClient,
	terms: SearchTerms,
	page: number
): Promise<SourcePage> {
	const kinds: Kind[] =
		terms.type === 'series' ? ['shows'] : terms.type === 'video' ? ['vods'] : ['shows', 'vods'];
	const answers = await Promise.all(
		kinds.map(async (kind) => ({
			kind,
			...(await client.getJson<RawTeaserList>(searchPath(kind, terms, page)))
		}))
	);

	const found = (kind: Kind) =>
		(answers.find((answer) => answer.kind === kind)?.teasers ?? []).filter(isOwn);
	const pages = found('shows').filter((teaser) => teaser.type === 'editorialPage');
	let sample = found('vods');
	// A search for series alone has no videos to look into yet
	if (pages.length && !kinds.includes('vods')) {
		const answer = await client.getJson<RawTeaserList>(searchPath('vods', terms, page));
		sample = (answer.teasers ?? []).filter(isOwn);
	}
	const listed = [...brandShows(pages, sample), ...found('shows').flatMap(showItem)];
	const shows = [...new Map(listed.map((item) => [item.id, item])).values()];
	let videos = dropVariants(found('vods').flatMap((teaser) => mapTeaser(teaser) ?? []));
	if (terms.type === 'video') videos = videos.filter((item) => item.type !== 'clip');

	// Shows named like the search term lead, loosely matching ones follow the videos
	const wanted = terms.q.toLowerCase();
	const named = (item: MediaItem) => item.title.toLowerCase().includes(wanted);
	const items = [...shows.filter(named), ...videos, ...shows.filter((item) => !named(item))].filter(
		(item) =>
			(!terms.audioDescription || item.hasAudioDescription) &&
			(!terms.subtitles || item.hasSubtitles)
	);

	const total = answers.reduce((sum, answer) => sum + (answer.pagination?.totalElements ?? 0), 0);
	const more = answers.some(
		({ kind, pagination }) => (page + 1) * pageSize(kind, terms) < (pagination?.totalElements ?? 0)
	);
	return { items, total, nextPage: more ? page + 1 : null };
}
