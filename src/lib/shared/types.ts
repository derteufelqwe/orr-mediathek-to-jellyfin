/** Types shared between server and browser. Everything here is plain JSON. */

import type { SourceId } from './sources.ts';

export type MediaType = 'series' | 'film' | 'episode' | 'clip';

export interface MediaItem {
	/** Source and the site's own id, e.g. "zdf:neuanfaenge-110" */
	id: string;
	source: SourceId;
	/** The title's page on the site it comes from */
	pageUrl: string | null;
	type: MediaType;
	title: string;
	description: string;
	imageUrl: string | null;
	posterUrl: string | null;
	channel: string | null;
	/** Series an episode or clip belongs to; null for films and series */
	seriesId: string | null;
	seriesTitle: string | null;
	season: number | null;
	episode: number | null;
	durationSeconds: number | null;
	airedAt: string | null;
	availableUntil: string | null;
	genre: string | null;
	fsk: number | null;
	year: number | null;
	hasAudioDescription: boolean;
	hasSubtitles: boolean;
}

export type SearchType = 'all' | 'series' | 'video' | 'clip';
export type SearchSort = 'relevance' | 'date';

export interface SearchTerms {
	q: string;
	type: SearchType;
	audioDescription: boolean;
	subtitles: boolean;
	sort: SearchSort;
}

/** The page each source continues with, as that source numbers them */
export type SearchCursor = Partial<Record<SourceId, number>>;

export interface SearchQuery extends SearchTerms {
	sources: SourceId[];
	/** Null for the first page */
	cursor: SearchCursor | null;
}

export interface SearchResult {
	items: MediaItem[];
	/** Number of hits the sources report, including entries without a video */
	total: number;
	/** Null when no source has more */
	next: SearchCursor | null;
	/** Sources that were not asked because they cannot answer this search */
	skipped: { source: SourceId; reason: string }[];
	/** Sources that could not be reached */
	failed: { source: SourceId; message: string }[];
}

export interface Season {
	/** null groups episodes published without season numbers */
	number: number | null;
	episodes: MediaItem[];
}

export interface SeriesDetail {
	series: MediaItem;
	seasons: Season[];
}

export type ItemDetail = { kind: 'video'; item: MediaItem } | ({ kind: 'series' } & SeriesDetail);

export type AudioTrack = 'main' | 'ad';

export interface QualityOption {
	/** "1080p50" for adaptive streams, "veryhigh" or "mp4-720p" for direct files */
	id: string;
	kind: 'hls' | 'file';
	/** Null where a direct file only has a vague name */
	height: number | null;
	sizeBytes: number | null;
}

export interface StreamOptions {
	qualities: QualityOption[];
	audioTracks: AudioTrack[];
	/** The main track is not German; there is no German one */
	originalAudio: boolean;
	hasSubtitles: boolean;
	durationSeconds: number | null;
}

/** The kind of library a download goes to */
export type LibraryFolder = 'movies' | 'shows' | 'clips';

/** The folder of each kind inside the download directory, as configured on the server */
export type LibraryFolders = Record<LibraryFolder, string>;

export interface Metadata {
	title: string;
	year: number | null;
	genre: string;
	plot: string;
}

export interface DownloadOptions {
	/** A quality id, a height such as "720p", or "best" */
	quality: string;
	audio: AudioTrack;
	subtitles: boolean;
	writeNfo: boolean;
}

export interface SingleDownloadRequest {
	kind: 'single';
	itemId: string;
	fileName: string;
	folder: LibraryFolder;
	options: DownloadOptions;
	metadata: Metadata;
}

export interface SeriesNaming {
	seriesTitle: string;
	seriesFolder: string;
	pattern: string;
	seasonFolders: boolean;
	skipExisting: boolean;
}

export interface SeriesDownloadRequest {
	kind: 'series';
	seriesId: string;
	episodeIds: string[];
	label: string;
	naming: SeriesNaming;
	options: DownloadOptions;
}

export type DownloadRequest = SingleDownloadRequest | SeriesDownloadRequest;

export type JobState = 'queued' | 'active' | 'paused' | 'failed' | 'done';

export interface Job {
	id: string;
	batchId: string | null;
	item: MediaItem;
	/** Path relative to the download directory, with forward slashes */
	target: string;
	options: DownloadOptions;
	metadata: Metadata;
	/** Present for episodes downloaded as part of a series */
	series: { title: string; folder: string; description: string; posterUrl: string | null } | null;
	overwrite: boolean;
	state: JobState;
	/** 0 to 1 */
	progress: number;
	downloadedBytes: number;
	totalBytes: number | null;
	bytesPerSecond: number;
	resolvedQuality: string | null;
	/** True once the running download can be paused without starting over */
	resumable: boolean;
	error: string | null;
	warning: string | null;
}

export interface Batch {
	id: string;
	label: string;
}

export interface QueueSnapshot {
	jobs: Job[];
	batches: Batch[];
	/** Ids of items whose downloaded file still exists */
	library: string[];
}

export interface ServerStatus {
	jellyfin: { configured: boolean; connected: boolean };
	downloadDir: string;
	folders: LibraryFolders;
	freeBytes: number | null;
	totalBytes: number | null;
}
