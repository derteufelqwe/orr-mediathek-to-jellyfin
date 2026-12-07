/** Turns ARTE's entries into the app's `MediaItem`. */
import { itemKey, SOURCES } from '../../../shared/sources.ts';
import type { MediaItem, MediaType } from '../../../shared/types.ts';
import { baseItem, httpsOnly, normalized, onSite, sameTitle, UNTITLED } from '../items.ts';
import type { RawParent, RawTeaser } from './raw-types.ts';

const SITE_ORIGIN = 'https://www.arte.tv';

/** "(2/6)" at the end of a title: the position in a series */
const PART = /\s*\((\d+)\/\d+\)\s*$/;
const SEASON = /\s*-?\s*Staffel (\d+)\s*$/i;

/** Without the line breaks and emphasis some texts carry as HTML */
const plain = (text: string) =>
	text
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<\/?[a-z][^>]*>/gi, '')
		.trim();

export const seasonNumber = (title: string): number | null => {
	const match = SEASON.exec(title.replace(PART, ''));
	return match ? Number(match[1]) : null;
};

/** A title without its position and season: "Hungry - Staffel 2 (1/6)" becomes "Hungry" */
const baseTitle = (title: string) => normalized(title.replace(PART, '').replace(SEASON, ''));

/** What is known about a video beyond its own entry, from the series it was found in */
export interface SeriesContext {
	series?: { id: string; title: string; magazine: boolean };
	season?: number | null;
	/** Single pages carry the episode number apart from the entry */
	episode?: number | null;
}

/** The series or magazine a video belongs to. Seasons and topics are not meant. */
export function seriesOf(parents: RawParent[] | null | undefined): SeriesContext['series'] {
	const parent = parents?.find(
		(entry) =>
			(entry.kind === 'TV_SERIES' || entry.kind === 'MAGAZINE') && entry.catalogType !== 'SEASON'
	);
	if (!parent?.programId || !parent.title) return undefined;
	return {
		id: parent.programId,
		title: baseTitle(parent.title),
		magazine: parent.kind === 'MAGAZINE'
	};
}

function images(teaser: RawTeaser) {
	// The query asks for the title written into the picture, which the app shows itself
	const template = httpsOnly(teaser.mainImage?.url?.split('?')[0]);
	const sized = (size: string) => template?.replace('__SIZE__', size) ?? null;
	return { imageUrl: sized('640x360'), posterUrl: sized('1920x1080') };
}

function common(teaser: RawTeaser, id: string, type: MediaType): MediaItem {
	const year = teaser.credits?.find((entry) => entry.code === 'PRODUCTION_YEAR')?.values?.[0];
	const versions = teaser.audioVersions?.map((entry) => entry.code ?? '') ?? [];

	return {
		...baseItem('arte', id, type),
		pageUrl: onSite(teaser.url, SITE_ORIGIN) ?? `${SITE_ORIGIN}/de/videos/${id}/`,
		title: normalized(teaser.title ?? '') || UNTITLED,
		// The full text is an essay, often with markup; the short one is a synopsis
		description: plain(teaser.shortDescription || teaser.fullDescription || ''),
		...images(teaser),
		channel: 'ARTE',
		durationSeconds: teaser.duration ?? null,
		airedAt: teaser.firstBroadcastDate ?? teaser.availability?.start ?? null,
		availableUntil: teaser.availability?.end ?? null,
		genre: teaser.genre?.label ?? null,
		fsk: teaser.ageRating ?? null,
		year: year && /^\d{4}$/.test(year) ? Number(year) : null,
		// Lists rarely say; the download dialog learns it from the streams
		hasAudioDescription: versions.some((code) => code.startsWith('AD')),
		hasSubtitles: versions.some((code) => code.startsWith('ST'))
	};
}

/** A series' episodes are titled by their own name, everything else keeps the full title. */
function videoTitle(teaser: RawTeaser, series: string | null, part: number | null): string {
	const title = normalized(teaser.title ?? '');
	const subtitle = normalized(teaser.subtitle ?? '');

	if (series && sameTitle(baseTitle(title), series)) {
		if (subtitle && !sameTitle(subtitle, series)) return subtitle;
		return part === null ? title : `Folge ${part}`;
	}
	const repeats = !subtitle || sameTitle(subtitle, title) || sameTitle(subtitle, series ?? '');
	return (repeats ? title : `${title} - ${subtitle}`) || UNTITLED;
}

/** The title's "(2/6)" counts within the season; ARTE's number field sometimes does not */
function episodeOf(teaser: RawTeaser, context: SeriesContext): number | null {
	const part = PART.exec(teaser.title ?? '')?.[1];
	return Number(part ?? context.episode ?? teaser.episodeInfo?.episode ?? 0) || null;
}

function seasonOf(
	teaser: RawTeaser,
	{ series, season }: SeriesContext,
	episode: number | null
): number | null {
	if (series?.magazine) return null;
	const known = season ?? seasonNumber(teaser.title ?? '') ?? teaser.episodeInfo?.season ?? null;
	// A series in parts without seasons is its first season
	return known ?? (series && episode !== null ? 1 : null);
}

/**
 * A video or a collection from any list. Null for trailers, topic pages, links and videos
 * that cannot be watched yet.
 */
export function mapTeaser(teaser: RawTeaser, context: SeriesContext = {}): MediaItem | null {
	const id = teaser.programId;
	const kind = teaser.kind?.code;
	if (!id || !SOURCES.arte.idPattern.test(id) || !teaser.title) return null;
	if (teaser.availability?.hasVideoStreams === false) return null;
	if (kind === 'TV_SERIES' || kind === 'MAGAZINE') return common(teaser, id, 'series');
	if (kind !== 'SHOW' && kind !== 'MANUAL_CLIP' && kind !== 'BONUS') return null;

	const { series } = context;
	const episode = episodeOf(teaser, context);
	let type: MediaType = 'clip';
	// Single programmes have "000" in their id; the others are numbered parts of something
	if (kind === 'SHOW') type = series || episode || !id.includes('-000-') ? 'episode' : 'film';

	return {
		...common(teaser, id, type),
		title: videoTitle(teaser, series?.title ?? null, episode),
		seriesId: series ? itemKey('arte', series.id) : null,
		seriesTitle: series?.title ?? null,
		season: type === 'episode' ? seasonOf(teaser, context, episode) : null,
		episode: type === 'episode' ? episode : null
	};
}

/** The entry of a collection's own page */
export const mapCollection = (teaser: RawTeaser, id: string): MediaItem =>
	common(teaser, id, 'series');
