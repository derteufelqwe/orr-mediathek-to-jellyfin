/** What a website has to offer so that titles can be found and downloaded from it. */
import type { SourceId } from '../../shared/sources.ts';
import type {
	AudioTrack,
	ItemDetail,
	MediaItem,
	QualityOption,
	SearchTerms
} from '../../shared/types.ts';

export interface SourcePage {
	items: MediaItem[];
	total: number;
	/** In the source's own numbering; null at the end */
	nextPage: number | null;
}

/** One audio track of an adaptive stream */
export interface AdaptiveTrack {
	video: string;
	/** Only if the audio has a playlist of its own */
	audio?: string;
	/** ISO 639-2 code of the spoken language, if it is not German */
	language?: string;
}

export type Stream =
	| { kind: 'hls'; tracks: Partial<Record<AudioTrack, AdaptiveTrack>> }
	| { kind: 'file'; urls: Partial<Record<AudioTrack, string>>; extension: '.mp4' | '.webm' };

export type ResolvedQuality = QualityOption & { stream: Stream };

export interface ResolvedStreams {
	/** Best first */
	qualities: ResolvedQuality[];
	audioTracks: AudioTrack[];
	/** WebVTT */
	captionsUrl: string | null;
	durationSeconds: number | null;
}

/** Item ids passed in are the site's own; items returned carry full item keys. */
export interface Source {
	readonly id: SourceId;
	/** `page` is null for the first page */
	search(terms: SearchTerms, page: number | null): Promise<SourcePage>;
	detail(nativeId: string): Promise<ItemDetail>;
	/** Stream addresses can expire, so they are never cached */
	streams(nativeId: string): Promise<ResolvedStreams>;
}

export const REQUEST_HEADERS = {
	'User-Agent': 'Mozilla/5.0 (compatible; Mediathek-Loader/0.1)',
	'Accept-Language': 'de-DE,de;q=0.9'
};

export const hasTrack = (stream: Stream, audio: AudioTrack): boolean =>
	Boolean(stream.kind === 'hls' ? stream.tracks[audio] : stream.urls[audio]);

export const availableTracks = (qualities: ResolvedQuality[]): AudioTrack[] =>
	qualities.some(({ stream }) => hasTrack(stream, 'ad')) ? ['main', 'ad'] : ['main'];
