/** What the mappers of all sources have in common. */
import { itemKey, type SourceId } from '../../shared/sources.ts';
import type { MediaItem, MediaType } from '../../shared/types.ts';

export const UNTITLED = 'Ohne Titel';

/** An item that nothing is known about yet; mappers add what their site says. */
export function baseItem(source: SourceId, nativeId: string, type: MediaType): MediaItem {
	return {
		id: itemKey(source, nativeId),
		source,
		pageUrl: null,
		type,
		title: UNTITLED,
		description: '',
		imageUrl: null,
		posterUrl: null,
		channel: null,
		seriesId: null,
		seriesTitle: null,
		season: null,
		episode: null,
		durationSeconds: null,
		airedAt: null,
		availableUntil: null,
		genre: null,
		fsk: null,
		year: null,
		hasAudioDescription: false,
		hasSubtitles: false
	};
}

export const httpsOnly = (url: string | null | undefined): string | null =>
	url?.startsWith('https://') ? url : null;

/** The address, if it is a page of that site */
export const onSite = (url: string | null | undefined, origin: string): string | null =>
	url?.startsWith(`${origin}/`) ? url : null;

/** The age in "fsk12", "FSK 16" or 6; null where there is none */
export function parseFsk(value: string | number | null | undefined): number | null {
	const age = /\d+/.exec(String(value ?? ''))?.[0];
	return age === undefined ? null : Number(age);
}

/** With single spaces and no blank ends */
export const normalized = (text: string): string => text.replace(/\s+/g, ' ').trim();

export const sameTitle = (a: string | undefined, b: string | undefined): boolean =>
	a?.toLowerCase() === b?.toLowerCase();

/** From the "AD" and "UT" markers ZDF and ARD list per video */
export const featureFlags = (features: string[] | undefined) => ({
	hasAudioDescription: features?.includes('AD') ?? false,
	hasSubtitles: features?.includes('UT') ?? false
});

export const withSeries = (
	item: MediaItem,
	series: Pick<MediaItem, 'id' | 'title'>
): MediaItem => ({
	...item,
	seriesId: series.id,
	seriesTitle: series.title
});

/** A film's page stands for its single video, which is then no part of a series. */
export const asFilm = (item: MediaItem): MediaItem => ({
	...item,
	type: 'film',
	seriesId: null,
	seriesTitle: null
});

/** One entry per id, in the place of the first and with the content of the last */
export const uniqueById = <T extends { id?: string }>(items: T[]): T[] => [
	...new Map(items.map((item) => [item.id, item])).values()
];
