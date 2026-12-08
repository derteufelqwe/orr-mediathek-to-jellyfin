/** Types shared between server and browser. All data described here is plain JSON. */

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

export const SEARCH_TYPES = ['all', 'series', 'video', 'clip'] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];
export const SEARCH_SORTS = ['relevance', 'date'] as const;
export type SearchSort = (typeof SEARCH_SORTS)[number];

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

export const EMPTY_SEARCH_RESULT: SearchResult = {
	items: [],
	total: 0,
	next: null,
	skipped: [],
	failed: []
};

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

export const AUDIO_TRACKS = ['main', 'ad'] as const;
export type AudioTrack = (typeof AUDIO_TRACKS)[number];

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

export const LIBRARY_FOLDERS = ['movies', 'shows', 'clips'] as const;
/** The kind of library a download goes to */
export type LibraryFolder = (typeof LIBRARY_FOLDERS)[number];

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

/** What the browser may ask a job to do */
export const JOB_ACTIONS = ['pause', 'resume', 'retry'] as const;
export type JobAction = (typeof JOB_ACTIONS)[number];

/** What the NFO files say about the series of an episode */
export interface JobSeries {
	title: string;
	description: string;
	posterUrl: string | null;
}

export interface MediathekSource {
	kind: 'mediathek';
	item: MediaItem;
	options: DownloadOptions;
}

export interface UploadSource {
	kind: 'upload';
	originalName: string;
	size: number;
}

/** What goes through the pipeline and how; the pipeline adds the rest of a `Job`. */
export interface JobSpec {
	batchId: string | null;
	source: MediathekSource | UploadSource;
	/** Path relative to the library, with forward slashes */
	target: string;
	metadata: Metadata;
	/** Null for videos that are not filed under a series */
	series: JobSeries | null;
	overwrite: boolean;
}

/**
 * A video is first brought to the staging directory (download or upload), then processed:
 * transcoded or copied into the library.
 */
export type JobStage = 'download' | 'upload' | 'process';

export interface Job extends JobSpec {
	id: string;
	state: JobState;
	stage: JobStage;
	/** An active job that waits for the browser to send, or for the transcoder to be free */
	waiting: boolean;
	/** 0 to 1, of the current stage */
	progress: number;
	/** Bytes moved or written by the current stage; the size of the video once done */
	downloadedBytes: number;
	totalBytes: number | null;
	bytesPerSecond: number;
	resolvedQuality: string | null;
	/** True once the running download can be paused without starting over */
	resumable: boolean;
	/** Of the video before processing, as ffprobe names it */
	videoCodec: string | null;
	/** Whether the video is converted to H.265; null until that is known */
	transcoded: boolean | null;
	/** Subtitles to save next to the video once it is in the library */
	captionsUrl: string | null;
	error: string | null;
	warning: string | null;
}

export type MediathekJob = Job & { source: MediathekSource };

export interface UploadFile {
	name: string;
	size: number;
}

export interface UploadEpisode extends UploadFile {
	episode: number;
	/** May be empty */
	title: string;
}

export type UploadRequest =
	| { kind: 'film'; title: string; year: number | null; file: UploadFile }
	| { kind: 'series'; seriesTitle: string; season: number; episodes: UploadEpisode[] };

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
	/** Of the library */
	freeBytes: number | null;
	totalBytes: number | null;
	/** Of the staging directory */
	staging: { freeBytes: number | null; totalBytes: number | null };
}
