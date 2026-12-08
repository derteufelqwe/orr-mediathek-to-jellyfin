/** Validation of everything the browser sends. */
import { MAX_QUERY_LENGTH, MAX_SERIES_EPISODES, MAX_UPLOAD_FILES } from '../shared/limits.ts';
import { videoExtension } from '../shared/naming.ts';
import { itemKey, parseItemKey, SOURCE_IDS, type SourceId } from '../shared/sources.ts';
import {
	AUDIO_TRACKS,
	JOB_ACTIONS,
	LIBRARY_FOLDERS,
	SEARCH_SORTS,
	SEARCH_TYPES,
	type DownloadOptions,
	type DownloadRequest,
	type JobAction,
	type Metadata,
	type SearchCursor,
	type SearchQuery,
	type UploadFile,
	type UploadRequest
} from '../shared/types.ts';
import { AppError } from './errors.ts';

/** The longest key a source's id pattern allows */
const MAX_KEY_LENGTH = 305;
const MAX_TEXT_LENGTH = 500;
const MAX_PLOT_LENGTH = 10_000;
/** Names are checked more closely later; this only keeps nonsense out */
const MAX_FILE_NAME_LENGTH = 255;
const MAX_NAMING_LENGTH = 150;
const MAX_QUALITY_LENGTH = 20;
const MAX_PAGE = 500;

const invalid = (what: string) => new AppError(`Ungültige Anfrage: ${what}`);

function object(value: unknown, what: string): Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) throw invalid(what);
	return value as Record<string, unknown>;
}

function text(value: unknown, what: string, max = MAX_TEXT_LENGTH): string {
	if (typeof value !== 'string' || value.length > max) throw invalid(what);
	return value;
}

function flag(value: unknown, what: string): boolean {
	if (typeof value !== 'boolean') throw invalid(what);
	return value;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], what: string): T {
	if (!allowed.includes(value as T)) throw invalid(what);
	return value as T;
}

export function itemId(value: unknown): string {
	const id = text(value, 'id', MAX_KEY_LENGTH);
	if (!parseItemKey(id)) throw invalid('id');
	return id;
}

export const itemIdFromParams = (params: { source: string; id: string }): string =>
	itemId(itemKey(params.source as SourceId, params.id));

/** The body of a request that moves one unit of the queue to the place of another */
export function reorderRequest(value: unknown): { from: string; to: string } {
	const { from, to } = (value ?? {}) as { from?: unknown; to?: unknown };
	if (typeof from !== 'string' || typeof to !== 'string') {
		throw new AppError('Ungültige Anfrage.');
	}
	return { from, to };
}

export function jobAction(value: unknown): JobAction {
	const { action } = (value ?? {}) as { action?: unknown };
	if (!JOB_ACTIONS.includes(action as JobAction)) throw new AppError('Unbekannte Aktion.');
	return action as JobAction;
}

function options(value: unknown): DownloadOptions {
	const raw = object(value, 'options');
	return {
		quality: text(raw.quality, 'quality', MAX_QUALITY_LENGTH),
		audio: oneOf(raw.audio, AUDIO_TRACKS, 'audio'),
		subtitles: flag(raw.subtitles, 'subtitles'),
		writeNfo: flag(raw.writeNfo, 'writeNfo')
	};
}

function metadata(value: unknown): Metadata {
	const raw = object(value, 'metadata');
	const year = raw.year;
	if (year !== null && !Number.isInteger(year)) throw invalid('year');
	return {
		title: text(raw.title, 'title'),
		year: year as number | null,
		genre: text(raw.genre, 'genre'),
		plot: text(raw.plot, 'plot', MAX_PLOT_LENGTH)
	};
}

export function downloadRequest(value: unknown): DownloadRequest {
	const raw = object(value, 'body');
	if (raw.kind === 'single') {
		return {
			kind: 'single',
			itemId: itemId(raw.itemId),
			fileName: text(raw.fileName, 'fileName', MAX_FILE_NAME_LENGTH),
			folder: oneOf(raw.folder, LIBRARY_FOLDERS, 'folder'),
			options: options(raw.options),
			metadata: metadata(raw.metadata)
		};
	}
	if (raw.kind === 'series') {
		if (!Array.isArray(raw.episodeIds) || raw.episodeIds.length > MAX_SERIES_EPISODES) {
			throw invalid('episodeIds');
		}
		const naming = object(raw.naming, 'naming');
		return {
			kind: 'series',
			seriesId: itemId(raw.seriesId),
			episodeIds: raw.episodeIds.map(itemId),
			label: text(raw.label, 'label'),
			naming: {
				seriesTitle: text(naming.seriesTitle, 'seriesTitle', MAX_NAMING_LENGTH),
				seriesFolder: text(naming.seriesFolder, 'seriesFolder', MAX_NAMING_LENGTH),
				pattern: text(naming.pattern, 'pattern', MAX_NAMING_LENGTH),
				seasonFolders: flag(naming.seasonFolders, 'seasonFolders'),
				skipExisting: flag(naming.skipExisting, 'skipExisting')
			},
			options: options(raw.options)
		};
	}
	throw invalid('kind');
}

function wholeNumber(value: unknown, what: string, min: number, max: number): number {
	if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
		throw invalid(what);
	}
	return value as number;
}

function uploadFile(value: Record<string, unknown>): UploadFile {
	const name = text(value.name, 'name', MAX_FILE_NAME_LENGTH);
	if (!videoExtension(name)) {
		throw new AppError(`Dieses Dateiformat wird nicht unterstützt: ${name}`);
	}
	return { name, size: wholeNumber(value.size, 'size', 1, Number.MAX_SAFE_INTEGER) };
}

function requiredTitle(value: unknown, message: string): string {
	const result = text(value, 'title', MAX_NAMING_LENGTH).trim();
	if (!result) throw new AppError(message);
	return result;
}

export function uploadRequest(value: unknown): UploadRequest {
	const raw = object(value, 'body');
	if (raw.kind === 'film') {
		return {
			kind: 'film',
			title: requiredTitle(raw.title, 'Gib einen Titel ein.'),
			year: raw.year === null ? null : wholeNumber(raw.year, 'year', 1870, 2200),
			file: uploadFile(object(raw.file, 'file'))
		};
	}
	if (raw.kind === 'series') {
		const { episodes } = raw;
		if (!Array.isArray(episodes) || !episodes.length || episodes.length > MAX_UPLOAD_FILES) {
			throw invalid('episodes');
		}
		return {
			kind: 'series',
			seriesTitle: requiredTitle(raw.seriesTitle, 'Gib einen Serientitel ein.'),
			season: wholeNumber(raw.season, 'season', 0, 9999),
			episodes: episodes.map((entry) => {
				const episode = object(entry, 'episode');
				return {
					...uploadFile(episode),
					episode: wholeNumber(episode.episode, 'episode', 0, 9999),
					title: text(episode.title, 'title', MAX_NAMING_LENGTH)
				};
			})
		};
	}
	throw invalid('kind');
}

/** Where a part of an uploaded file starts */
export function uploadOffset(value: string | null): number {
	if (!value || !/^\d{1,15}$/.test(value)) throw invalid('offset');
	return Number(value);
}

/** "zdf,ard"; all sources if not given */
function sources(value: string | null): SearchQuery['sources'] {
	if (value === null) return [...SOURCE_IDS];
	return [...new Set(value.split(',').map((id) => oneOf(id, SOURCE_IDS, 'src')))];
}

/** "zdf:3,ard:1": the page each source continues with */
function cursor(value: string | null): SearchCursor | null {
	if (value === null) return null;
	const pages: SearchCursor = {};
	for (const part of value.split(',')) {
		const [id, number = '', ...rest] = part.split(':');
		const page = Number(number);
		if (rest.length || !/^\d{1,3}$/.test(number) || page > MAX_PAGE) throw invalid('cursor');
		pages[oneOf(id, SOURCE_IDS, 'cursor')] = page;
	}
	return pages;
}

export function searchQuery(params: URLSearchParams): SearchQuery {
	return {
		q: text(params.get('q')?.trim() ?? '', 'q', MAX_QUERY_LENGTH),
		type: oneOf(params.get('type') ?? 'all', SEARCH_TYPES, 'type'),
		audioDescription: params.get('ad') === '1',
		subtitles: params.get('ut') === '1',
		sort: oneOf(params.get('sort') ?? 'relevance', SEARCH_SORTS, 'sort'),
		sources: sources(params.get('src')),
		cursor: cursor(params.get('cursor'))
	};
}
