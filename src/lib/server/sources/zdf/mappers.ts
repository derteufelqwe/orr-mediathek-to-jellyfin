/** Turns ZDF documents and teasers into the app's `MediaItem`. */
import { itemKey } from '../../../shared/sources.ts';
import type { MediaItem, MediaType } from '../../../shared/types.ts';
import { baseItem, featureFlags, httpsOnly, onSite, parseFsk, UNTITLED } from '../items.ts';
import { SITE_ORIGIN } from './client.ts';
import { BRAND, SEASON, SHARING_URL, TARGET, type RawDocument } from './raw-types.ts';

const THUMBNAIL_LAYOUTS = ['768x432', '640x360', '1280x720', '384x216'];
const POSTER_LAYOUTS = ['1920x1080', '1280x720', 'original'];

export const isMovieBrandId = (id: string): boolean => /-movie-\d+$/.test(id);

function isMovieVideoUrl(url: string | undefined): boolean {
	if (!url) return false;
	return /\/video\/filme\//.test(url) || /-movie-\d+\//.test(url);
}

const toNumber = (value: number | string | null | undefined): number | null => {
	if (value === null || value === undefined || value === '') return null;
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : null;
};

/** Port of `extract_episode_info`. Both numbers are needed, otherwise neither is used. */
export function episodeInfo(document: RawDocument): { season: number; episode: number } | null {
	const programme = document.programmeItem?.[0]?.[TARGET];
	const season = toNumber(programme?.[SEASON]?.seasonNumber ?? document.episodeInfo?.seasonNumber);
	const episode = toNumber(programme?.episodeNumber ?? document.episodeInfo?.episodeNumber);
	return season === null || episode === null ? null : { season, episode };
}

function mediaType(document: RawDocument): MediaType | null {
	const playable = Boolean(document.mainVideoContent?.[TARGET]);
	switch (document.contentType) {
		case 'brand':
			return 'series';
		case 'episode':
			if (!playable) return null;
			return isMovieVideoUrl(document[SHARING_URL]) ? 'film' : 'episode';
		case 'clip':
		case 'news':
			return playable ? 'clip' : null;
		default:
			return null;
	}
}

function pickImage(document: RawDocument, preferred: string[]): string | null {
	const layouts = document.teaserImageRef?.layouts;
	if (!layouts) return null;
	const url = preferred.map((key) => layouts[key]).find(Boolean) ?? Object.values(layouts)[0];
	return httpsOnly(url);
}

/** Returns null for documents that are neither a series nor a playable video. */
export function mapItem(document: RawDocument): MediaItem | null {
	const type = mediaType(document);
	if (!type || !document.id) return null;

	const video = document.mainVideoContent?.[TARGET];
	const programme = document.programmeItem?.[0]?.[TARGET];
	const brand = document[BRAND]?.[TARGET];
	const hasSeries = type === 'episode' || type === 'clip';
	const numbers = type === 'episode' ? episodeInfo(document) : null;

	return {
		...baseItem('zdf', document.id, type),
		pageUrl: onSite(document[SHARING_URL], SITE_ORIGIN),
		title: (document.title ?? document.teaserHeadline ?? UNTITLED).trim(),
		description: (document.leadParagraph ?? document.teasertext ?? '').trim(),
		imageUrl: pickImage(document, THUMBNAIL_LAYOUTS),
		posterUrl: pickImage(document, POSTER_LAYOUTS),
		channel: document.tvService ?? null,
		seriesId: hasSeries && brand?.id ? itemKey('zdf', brand.id) : null,
		seriesTitle: hasSeries ? ((brand?.title ?? brand?.teaserHeadline)?.trim() ?? null) : null,
		season: numbers?.season ?? null,
		episode: numbers?.episode ?? null,
		durationSeconds: video?.duration ?? null,
		airedAt: type === 'series' ? null : (document.editorialDate ?? null),
		availableUntil: document.endDate ?? video?.visibleTo ?? null,
		genre: programme?.genre?.trim() || null,
		fsk: parseFsk(programme?.fsk ?? video?.fsk),
		year: toNumber(programme?.year),
		...featureFlags(video?.attrs)
	};
}
