/**
 * Seasons and episode numbers from the API behind zdf.de. The content documents list only
 * some of a show's episodes, often without numbers. The API is not documented, so callers
 * have to cope with it failing.
 */
import { itemKey } from '../../../shared/sources.ts';
import type { MediaItem } from '../../../shared/types.ts';
import { AppError } from '../../errors.ts';
import { mapLimited } from '../../map-limited.ts';
import { SITE_ORIGIN, type ZdfClient } from './client.ts';

const PAGE_SIZE = 100;
const MAX_EPISODES = 2000;

/** The kinds of series pages. One that ZDF adds later has no seasons here. */
const COLLECTIONS = [
	'DefaultNoSections',
	'DefaultWithSections',
	'EndlessSeries',
	'HybridBingeSeries',
	'MiniSeries',
	'SeasonSeries'
];

const EPISODE_FIELDS = `
	canonical sharingUrl title leadParagraph editorialDate productionYear
	contentOwner { title }
	availability { vod { visibleTo fsk } }
	teaser { title description imageWithoutLogo { layouts { dim768X432 dim1920X1080 } } }
	episodeInfo { episodeNumber }
	streamingOptions { ad ut }
	currentMedia { nodes { ... on VodMedia { duration vodMediaType } } }
`;

const page = (after: string) => `
	episodes(first: ${PAGE_SIZE}${after}) {
		pageInfo { hasNextPage endCursor }
		nodes { ${EPISODE_FIELDS} }
	}
`;

/** The collection types share no interface for their seasons, so each is named. */
const collectionQuery = (variables: string, seasons: string) => `
	query Seasons($canonical: String!${variables}) {
		smartCollectionByCanonical(canonical: $canonical) {
			${COLLECTIONS.map((type) => `... on ${type}SmartCollection { ${seasons} }`).join('\n')}
		}
	}
`;

const ALL_SEASONS = collectionQuery(
	'',
	`seasons(first: ${PAGE_SIZE}) { nodes { number ${page('')} } }`
);

const NEXT_PAGE = collectionQuery(
	', $index: Int!, $after: Cursor',
	`seasons(first: 1, offset: $index) { nodes { number ${page(', after: $after')} } }`
);

export interface RawGqlEpisode {
	canonical?: string | null;
	sharingUrl?: string | null;
	title?: string | null;
	leadParagraph?: string | null;
	editorialDate?: string | null;
	productionYear?: number | null;
	contentOwner?: { title?: string | null } | null;
	availability?: { vod?: { visibleTo?: string | null; fsk?: string | null } | null } | null;
	teaser?: {
		title?: string | null;
		description?: string | null;
		imageWithoutLogo?: {
			layouts?: { dim768X432?: string | null; dim1920X1080?: string | null } | null;
		} | null;
	} | null;
	episodeInfo?: { seasonNumber?: number | null; episodeNumber?: number | null } | null;
	streamingOptions?: { ad?: boolean | null; ut?: boolean | null } | null;
	currentMedia?: {
		nodes?: { duration?: number | null; vodMediaType?: string | null }[] | null;
	} | null;
}

interface RawGqlSeason {
	number?: number | null;
	episodes?: {
		pageInfo?: { hasNextPage?: boolean; endCursor?: string | null } | null;
		nodes?: RawGqlEpisode[] | null;
	} | null;
}

interface RawGqlSeasons {
	smartCollectionByCanonical?: { seasons?: { nodes?: RawGqlSeason[] | null } | null } | null;
}

export interface GqlSeason {
	number: number | null;
	episodes: RawGqlEpisode[];
}

const incomplete = () => new AppError('ZDF liefert eine Staffel unvollständig.', 502);

/** Every season with all its episodes, or null if the series page knows no seasons. */
export async function loadSeasons(
	client: ZdfClient,
	canonical: string
): Promise<GqlSeason[] | null> {
	const data = await client.graphql<RawGqlSeasons>(ALL_SEASONS, { canonical });
	const seasons = data.smartCollectionByCanonical?.seasons?.nodes;
	if (!seasons?.length) return null;

	let total = seasons.reduce((sum, season) => sum + (season.episodes?.nodes?.length ?? 0), 0);

	return mapLimited([...seasons.entries()], async ([index, season]) => {
		// A half read season would pass for a complete one
		if (!season.episodes?.nodes) throw incomplete();
		const episodes = [...season.episodes.nodes];

		let info = season.episodes.pageInfo;
		while (info?.hasNextPage && info.endCursor && total < MAX_EPISODES) {
			const next = await client.graphql<RawGqlSeasons>(NEXT_PAGE, {
				canonical,
				index,
				after: info.endCursor
			});
			const part = next.smartCollectionByCanonical?.seasons?.nodes?.[0]?.episodes;
			if (!part?.nodes) throw incomplete();
			if (!part.nodes.length) break;
			episodes.push(...part.nodes);
			total += part.nodes.length;
			info = part.pageInfo;
		}
		return { number: season.number ?? null, episodes };
	});
}

const https = (url: string | null | undefined) => (url?.startsWith('https://') ? url : null);

/** Null for entries without a video. */
export function mapGraphqlEpisode(
	node: RawGqlEpisode,
	season: number | null,
	series: { id: string; title: string }
): MediaItem | null {
	const media = node.currentMedia?.nodes ?? [];
	if (!node.canonical || !media.length) return null;

	const vod = node.availability?.vod;
	const images = node.teaser?.imageWithoutLogo?.layouts;
	const fsk = /\d+/.exec(vod?.fsk ?? '')?.[0];
	const video = media.find((entry) => entry.vodMediaType === 'DEFAULT') ?? media[0];

	return {
		id: itemKey('zdf', node.canonical),
		source: 'zdf',
		pageUrl: node.sharingUrl?.startsWith(`${SITE_ORIGIN}/`) ? node.sharingUrl : null,
		type: 'episode',
		title: (node.teaser?.title || node.title || 'Ohne Titel').trim(),
		description: (node.leadParagraph || node.teaser?.description || '').trim(),
		imageUrl: https(images?.dim768X432),
		posterUrl: https(images?.dim1920X1080),
		channel: node.contentOwner?.title ?? null,
		seriesId: series.id,
		seriesTitle: series.title,
		season,
		episode: node.episodeInfo?.episodeNumber ?? null,
		durationSeconds: video?.duration ?? null,
		airedAt: node.editorialDate ?? null,
		availableUntil: vod?.visibleTo ?? null,
		genre: null,
		fsk: fsk === undefined ? null : Number(fsk),
		year: node.productionYear ?? null,
		hasAudioDescription: node.streamingOptions?.ad ?? false,
		hasSubtitles: node.streamingOptions?.ut ?? false
	};
}

const NUMBERS = `
	query Numbers($canonical: String!) {
		videoByCanonical(canonical: $canonical) { episodeInfo { seasonNumber episodeNumber } }
	}
`;

/** Season and episode of a single video, if ZDF counts it as an episode. */
export async function episodeNumbers(
	client: ZdfClient,
	canonical: string
): Promise<{ season: number; episode: number } | null> {
	const data = await client.graphql<{
		videoByCanonical?: Pick<RawGqlEpisode, 'episodeInfo'> | null;
	}>(NUMBERS, { canonical });
	const info = data.videoByCanonical?.episodeInfo;
	const season = info?.seasonNumber;
	const episode = info?.episodeNumber;
	return typeof season === 'number' && typeof episode === 'number' ? { season, episode } : null;
}
