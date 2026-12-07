/** Turns the ARD API's entries into the app's `MediaItem`. */
import { itemKey, SOURCES } from '../../../shared/sources.ts';
import type { MediaItem, MediaType } from '../../../shared/types.ts';
import {
	baseItem,
	featureFlags,
	httpsOnly,
	normalized,
	parseFsk,
	sameTitle,
	UNTITLED
} from '../items.ts';
import type {
	RawGrouping,
	RawImage,
	RawItemPage,
	RawPublication,
	RawShow,
	RawTeaser
} from './raw-types.ts';

const SITE_ORIGIN = 'https://www.ardmediathek.de';
const THUMBNAIL_WIDTH = 640;
const POSTER_WIDTH = 1920;

/** Separate entries with another sound or picture of the same video */
const VARIANT = /\s*\((Audiodeskription|(?:mit )?Gebärdensprache)\)/i;
const NUMBERS = /\s*\(S(\d+)\/E(\d+)\)/;

export const synopsisText = (synopsis: string): string => synopsis.replace(/\r\n/g, '\n').trim();

/**
 * The ARD has no fields for season and episode; they are part of the title, as in
 * "Folge 8 · Staffel 5 | Babylon Berlin (S05/E08)".
 */
export function parseTitle(
	raw: string,
	seriesTitle: string | null
): { title: string; season: number | null; episode: number | null } {
	const variant = VARIANT.exec(raw)?.[1];
	const numbers = NUMBERS.exec(raw);
	let title = normalized(raw.replace(VARIANT, '').replace(NUMBERS, ''));

	// The prefix says the numbers again, and the rest is often just the series
	const prefixed = /^Folge (\d+) · Staffel \d+ \| (.+)$/.exec(title);
	if (prefixed) {
		const rest = prefixed[2] as string;
		const isSeries = sameTitle(rest, normalized(seriesTitle ?? ''));
		title = isSeries ? `Folge ${prefixed[1]}` : rest;
	}
	return {
		title: variant ? `${title} (${variant})` : title || UNTITLED,
		season: numbers ? Number(numbers[1]) : null,
		episode: numbers ? Number(numbers[2]) : null
	};
}

/** Drops "(Audiodeskription)" entries and the like where the plain video is listed too. */
export function dropVariants(items: MediaItem[]): MediaItem[] {
	const key = (item: MediaItem) =>
		[
			item.seriesId,
			item.season,
			item.episode,
			item.title.replace(VARIANT, ''),
			item.season === null ? item.airedAt?.slice(0, 10) : ''
		].join('|');
	const plain = new Set(items.filter((item) => !VARIANT.test(item.title)).map(key));
	return items.filter((item) => !VARIANT.test(item.title) || !plain.has(key(item)));
}

/** The id of a show as the grouping and asset endpoints expect it. */
export function showId(show: RawShow | null | undefined): string | null {
	const id = show?.self?.id ?? show?.id;
	if (!id) return null;
	return SOURCES.ard.idPattern.test(id) ? id : Buffer.from(id).toString('base64url');
}

const image = (source: RawImage | undefined, width: number): string | null =>
	httpsOnly(source?.src?.replace('{width}', String(width)));

/** "Fernsehfilm Deutschland 2025 …" at the start of many descriptions */
export function productionYear(synopsis: string): number | null {
	const match = /^\S*(?:film|serie)\s+(?:[^\d\n]{0,60}?\s)?((?:19|20)\d{2})\b/i.exec(synopsis);
	return match ? Number(match[1]) : null;
}

function videoType(coreAssetType: string | undefined, show: RawShow | null | undefined): MediaType {
	if (coreAssetType === 'SECTION' || coreAssetType?.startsWith('EXTRA')) return 'clip';
	return !show || show.coreAssetType === 'SINGLE' ? 'film' : 'episode';
}

interface VideoFields {
	id: string;
	coreAssetType?: string;
	title: string;
	synopsis?: string;
	durationSeconds?: number;
	broadcastedOn?: string;
	availableTo?: string;
	binaryFeatures?: string[];
	maturityContentRating?: string;
	image?: RawImage;
	publicationService?: RawPublication;
	show?: RawShow | null;
}

function video(fields: VideoFields): MediaItem {
	const type = videoType(fields.coreAssetType, fields.show);
	const series = type === 'film' ? null : showId(fields.show);
	const seriesTitle = series ? normalized(fields.show?.title ?? '') || null : null;
	const { title, season, episode } = parseTitle(fields.title, seriesTitle);
	const description = synopsisText(fields.synopsis ?? '');

	return {
		...baseItem('ard', fields.id, type),
		pageUrl: `${SITE_ORIGIN}/video/${fields.id}`,
		title,
		description,
		imageUrl: image(fields.image, THUMBNAIL_WIDTH),
		posterUrl: image(fields.image, POSTER_WIDTH),
		channel: fields.publicationService?.name ?? null,
		seriesId: series ? itemKey('ard', series) : null,
		seriesTitle,
		season: type === 'episode' ? season : null,
		episode: type === 'episode' ? episode : null,
		durationSeconds: fields.durationSeconds ?? null,
		airedAt: fields.broadcastedOn ?? null,
		availableUntil: fields.availableTo ?? null,
		fsk: parseFsk(fields.maturityContentRating),
		year: productionYear(description),
		...featureFlags(fields.binaryFeatures)
	};
}

/** A video in a search result or in a show's list. Null for livestreams and the like. */
export function mapTeaser(teaser: RawTeaser): MediaItem | null {
	const title = teaser.longTitle ?? teaser.mediumTitle ?? teaser.shortTitle;
	if (!teaser.id || !title || (teaser.type && teaser.type !== 'ondemand')) return null;
	return video({
		...teaser,
		id: teaser.id,
		title,
		durationSeconds: teaser.duration,
		image: teaser.images?.aspect16x9
	});
}

/** Null if the page is not one video on demand. */
export function mapItemPage(page: RawItemPage, id: string): MediaItem | null {
	const player = page.widgets?.[0];
	if (!player?.title || player.type !== 'player_ondemand') return null;
	return video({
		...player,
		id,
		title: player.title,
		coreAssetType: page.coreAssetType,
		durationSeconds: player.mediaCollection?.embedded?.meta?.durationSeconds
	});
}

/** A show, from its page or from the search for shows. */
export function mapShow(show: RawGrouping, id: string): MediaItem {
	const picture = show.images?.aspect16x9 ?? show.image;
	return {
		...baseItem('ard', id, 'series'),
		pageUrl: `${SITE_ORIGIN}/sendung/sendung/${id}`,
		title: normalized(show.title ?? '') || UNTITLED,
		description: (show.synopsis ?? '').trim(),
		imageUrl: image(picture, THUMBNAIL_WIDTH),
		posterUrl: image(show.heroImage ?? picture, POSTER_WIDTH),
		channel: show.publicationService?.name ?? null,
		...featureFlags(show.binaryFeatures)
	};
}
