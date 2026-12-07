/** Validation of everything the browser sends. */
import type {
	DownloadOptions,
	DownloadRequest,
	Metadata,
	SearchQuery,
	SearchSort,
	SearchType
} from '../shared/types.ts';
import { AppError } from './errors.ts';

const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,300}$/;

const invalid = (what: string) => new AppError(`Ungültige Anfrage: ${what}`);

function object(value: unknown, what: string): Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) throw invalid(what);
	return value as Record<string, unknown>;
}

function text(value: unknown, what: string, max = 500): string {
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
	const id = text(value, 'id', 301);
	if (!ID.test(id)) throw invalid('id');
	return id;
}

function options(value: unknown): DownloadOptions {
	const raw = object(value, 'options');
	return {
		quality: text(raw.quality, 'quality', 20),
		audio: oneOf(raw.audio, ['main', 'ad'], 'audio'),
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
		plot: text(raw.plot, 'plot', 10_000)
	};
}

export function downloadRequest(value: unknown): DownloadRequest {
	const raw = object(value, 'body');
	if (raw.kind === 'single') {
		return {
			kind: 'single',
			itemId: itemId(raw.itemId),
			fileName: text(raw.fileName, 'fileName', 255),
			folder: oneOf(raw.folder, ['movies', 'shows', 'clips'], 'folder'),
			options: options(raw.options),
			metadata: metadata(raw.metadata)
		};
	}
	if (raw.kind === 'series') {
		if (!Array.isArray(raw.episodeIds) || raw.episodeIds.length > 2000) throw invalid('episodeIds');
		const naming = object(raw.naming, 'naming');
		return {
			kind: 'series',
			seriesId: itemId(raw.seriesId),
			episodeIds: raw.episodeIds.map(itemId),
			label: text(raw.label, 'label'),
			naming: {
				seriesTitle: text(naming.seriesTitle, 'seriesTitle', 150),
				seriesFolder: text(naming.seriesFolder, 'seriesFolder', 150),
				pattern: text(naming.pattern, 'pattern', 150),
				seasonFolders: flag(naming.seasonFolders, 'seasonFolders'),
				skipExisting: flag(naming.skipExisting, 'skipExisting')
			},
			options: options(raw.options)
		};
	}
	throw invalid('kind');
}

export function searchQuery(params: URLSearchParams): SearchQuery {
	const page = Number(params.get('page') ?? 1);
	if (!Number.isInteger(page) || page < 1 || page > 500) throw invalid('page');
	return {
		q: text(params.get('q')?.trim() ?? '', 'q', 200),
		type: oneOf<SearchType>(
			params.get('type') ?? 'all',
			['all', 'series', 'video', 'clip'],
			'type'
		),
		audioDescription: params.get('ad') === '1',
		subtitles: params.get('ut') === '1',
		sort: oneOf<SearchSort>(params.get('sort') ?? 'relevance', ['relevance', 'date'], 'sort'),
		page
	};
}
