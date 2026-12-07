/** Turns ARTE's entries into the app's `MediaItem`. */
import { itemKey, SOURCES } from '../../../shared/sources.ts';
import type { MediaItem, MediaType } from '../../../shared/types.ts';
import type { RawParent, RawTeaser } from './raw-types.ts';

/** "(2/6)" at the end of a title: the position in a series */
const PART = /\s*\((\d+)\/\d+\)\s*$/;
const SEASON = /\s*-?\s*Staffel (\d+)\s*$/i;

const normalized = (text: string) => text.replace(/\s+/g, ' ').trim();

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
export interface Context {
	series?: { id: string; title: string; magazine: boolean };
	season?: number | null;
	/** Single pages carry the episode number apart from the entry */
	episode?: number | null;
}

/** The series or magazine a video belongs to. Seasons and topics are not meant. */
export function seriesOf(parents: RawParent[] | null | undefined): Context['series'] {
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
	const template = teaser.mainImage?.url?.split('?')[0];
	const sized = (size: string) =>
		template?.startsWith('https://') ? template.replace('__SIZE__', size) : null;
	return { imageUrl: sized('640x360'), posterUrl: sized('1920x1080') };
}

function base(teaser: RawTeaser, id: string, type: MediaType): MediaItem {
	const page = teaser.url?.startsWith('https://www.arte.tv/')
		? teaser.url
		: `https://www.arte.tv/de/videos/${id}/`;
	const year = teaser.credits?.find((entry) => entry.code === 'PRODUCTION_YEAR')?.values?.[0];
	const versions = teaser.audioVersions?.map((entry) => entry.code ?? '') ?? [];

	return {
		id: itemKey('arte', id),
		source: 'arte',
		pageUrl: page,
		type,
		title: normalized(teaser.title ?? '') || 'Ohne Titel',
		// The full text is an essay, often with markup; the short one is a synopsis
		description: plain(teaser.shortDescription || teaser.fullDescription || ''),
		...images(teaser),
		channel: 'ARTE',
		seriesId: null,
		seriesTitle: null,
		season: null,
		episode: null,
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
	const sameAs = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

	if (series && sameAs(baseTitle(title), series)) {
		if (subtitle && !sameAs(subtitle, series)) return subtitle;
		return part === null ? title : `Folge ${part}`;
	}
	const repeats = !subtitle || sameAs(subtitle, title) || sameAs(subtitle, series ?? '');
	return (repeats ? title : `${title} - ${subtitle}`) || 'Ohne Titel';
}

/**
 * A video or a collection from any list. Null for trailers, topic pages, links and videos
 * that cannot be watched yet.
 */
export function mapTeaser(teaser: RawTeaser, context: Context = {}): MediaItem | null {
	const id = teaser.programId;
	const kind = teaser.kind?.code;
	if (!id || !SOURCES.arte.idPattern.test(id) || !teaser.title) return null;
	if (teaser.availability?.hasVideoStreams === false) return null;
	if (kind === 'TV_SERIES' || kind === 'MAGAZINE') return base(teaser, id, 'series');
	if (kind !== 'SHOW' && kind !== 'MANUAL_CLIP' && kind !== 'BONUS') return null;

	const { series } = context;
	// The title's "(2/6)" counts within the season; ARTE's number field sometimes does not
	const part = Number(
		PART.exec(teaser.title)?.[1] ?? context.episode ?? teaser.episodeInfo?.episode ?? 0
	);
	const episode = part || null;
	let type: MediaType = 'clip';
	// Single programmes have "000" in their id; the others are numbered parts of something
	if (kind === 'SHOW') type = series || episode || !id.includes('-000-') ? 'episode' : 'film';

	let season: number | null = null;
	if (type === 'episode' && !series?.magazine) {
		season = context.season ?? seasonNumber(teaser.title) ?? teaser.episodeInfo?.season ?? null;
		// A series in parts without seasons is its first season
		if (season === null && series && episode !== null) season = 1;
	}

	return {
		...base(teaser, id, type),
		title: videoTitle(teaser, series?.title ?? null, episode),
		seriesId: series ? itemKey('arte', series.id) : null,
		seriesTitle: series?.title ?? null,
		season,
		episode: type === 'episode' ? episode : null
	};
}

/** The entry of a collection's own page */
export function mapCollection(teaser: RawTeaser, id: string): MediaItem {
	return base(teaser, id, 'series');
}
