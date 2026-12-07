/**
 * The websites downloads come from and what each of them can do. Item ids carry the source
 * ("zdf:neuanfaenge-110"), so ids of different sites never collide.
 */
import type { SearchSort, SearchTerms, SearchType } from './types.ts';

export const SOURCE_IDS = ['zdf', 'ard', 'arte'] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

interface SourceInfo {
	name: string;
	shortName: string;
	/** Shape of the site's own ids */
	idPattern: RegExp;
	/** What the site's search offers; it is not asked for anything else */
	types: readonly SearchType[];
	sorts: readonly SearchSort[];
	audioDescriptionFilter: boolean;
	subtitleFilter: boolean;
}

export const SOURCES: Record<SourceId, SourceInfo> = {
	zdf: {
		name: 'ZDF Mediathek',
		shortName: 'ZDF',
		idPattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,300}$/,
		types: ['all', 'series', 'video', 'clip'],
		sorts: ['relevance', 'date'],
		audioDescriptionFilter: true,
		subtitleFilter: true
	},
	ard: {
		name: 'ARD Mediathek',
		shortName: 'ARD',
		idPattern: /^[A-Za-z0-9_-]{8,256}$/,
		types: ['all', 'series', 'video'],
		sorts: ['relevance', 'date'],
		audioDescriptionFilter: true,
		subtitleFilter: true
	},
	arte: {
		name: 'ARTE Mediathek',
		shortName: 'ARTE',
		idPattern: /^(?:\d{6}-\d{3}-[A-Z]|RC-\d{6,8})$/,
		types: ['all', 'series', 'video', 'clip'],
		sorts: ['relevance'],
		audioDescriptionFilter: false,
		subtitleFilter: false
	}
};

export const itemKey = (source: SourceId, nativeId: string): string => `${source}:${nativeId}`;

/** The two parts of a key, unchecked. The source is empty if there is no colon. */
export function splitItemKey(key: string): { source: string; nativeId: string } {
	const colon = key.indexOf(':');
	return { source: key.slice(0, Math.max(0, colon)), nativeId: key.slice(colon + 1) };
}

/** Null if the source is unknown or the id cannot be one of its ids. */
export function parseItemKey(key: string): { source: SourceId; nativeId: string } | null {
	const parts = splitItemKey(key);
	const source = SOURCE_IDS.find((id) => id === parts.source);
	return source && SOURCES[source].idPattern.test(parts.nativeId)
		? { source, nativeId: parts.nativeId }
		: null;
}

const MISSING_TYPES: Record<SearchType, string> = {
	all: 'keine Suche',
	series: 'keine Serien',
	video: 'keine Filme und Folgen',
	clip: 'keine Clips'
};

/** Why a source cannot answer a search, or null if it can. */
export function unsupported(source: SourceId, terms: Omit<SearchTerms, 'q'>): string | null {
	const info = SOURCES[source];
	if (!info.types.includes(terms.type)) return MISSING_TYPES[terms.type];
	if (!info.sorts.includes(terms.sort)) return 'keine Sortierung nach Datum';
	if (terms.audioDescription && !info.audioDescriptionFilter) {
		return 'kein Filter für Audiodeskription';
	}
	if (terms.subtitles && !info.subtitleFilter) return 'kein Filter für Untertitel';
	return null;
}

/** The route parameters of a title's page, e.g. "/titel/zdf/neuanfaenge-110" */
export function titleParams(key: string): { source: SourceId; id: string } {
	const { source, nativeId } = splitItemKey(key);
	return { source: source as SourceId, id: nativeId };
}
