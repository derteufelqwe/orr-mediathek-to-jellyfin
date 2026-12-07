/**
 * File naming following Jellyfin conventions. The dialogs use these functions for their
 * previews and the server uses the same ones to create jobs, so both always agree.
 */
import { splitItemKey } from './sources.ts';
import type { LibraryFolder, LibraryFolders, MediaItem, SeriesNaming } from './types.ts';

export const DEFAULT_FOLDERS: LibraryFolders = { movies: 'movies', shows: 'shows', clips: 'clips' };
export const DEFAULT_PATTERN = '{Serie} - S{Staffel}E{Folge} - {Titel}';
export const PATTERN_TOKENS = ['{Serie}', '{Staffel}', '{Folge}', '{Titel}'] as const;
const FORBIDDEN_CHARS_HINT = '< > : " / \\ | ? *';

const MAX_NAME_LENGTH = 180;
export const FORBIDDEN_IN_NAME = /[<>:"/\\|?*\p{Cc}]/u;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

const pad = (value: number): string => String(value).padStart(2, '0');

/** Why a single path segment cannot be used, or null if it can. */
export function nameProblem(name: string): string | null {
	if (!name.trim()) return 'Der Name darf nicht leer sein.';
	if (FORBIDDEN_IN_NAME.test(name))
		return `Diese Zeichen sind nicht erlaubt: ${FORBIDDEN_CHARS_HINT}`;
	if (/^[.\s]|[.\s]$/.test(name))
		return 'Der Name darf nicht mit Punkt oder Leerzeichen beginnen oder enden.';
	if (WINDOWS_RESERVED.test(name)) return 'Dieser Name ist unter Windows reserviert.';
	if (name.length > MAX_NAME_LENGTH) return `Der Name ist länger als ${MAX_NAME_LENGTH} Zeichen.`;
	return null;
}

/** Turns arbitrary text (for example an episode title) into a valid path segment. */
export function safeName(text: string): string {
	const cleaned = text
		.replace(new RegExp(FORBIDDEN_IN_NAME, 'gu'), ' ')
		.replace(/\s+/g, ' ')
		.slice(0, MAX_NAME_LENGTH)
		.replace(/^[.\s]+|[.\s]+$/g, '');
	if (!cleaned) return 'Unbenannt';
	return WINDOWS_RESERVED.test(cleaned) ? `_${cleaned}` : cleaned;
}

export function defaultFolder(item: MediaItem): LibraryFolder {
	if (item.type === 'episode' && item.seriesTitle) return 'shows';
	return item.type === 'clip' ? 'clips' : 'movies';
}

export function episodeCode(item: MediaItem): string | null {
	if (item.season === null || item.episode === null) return null;
	return `S${pad(item.season)}E${pad(item.episode)}`;
}

export function defaultFileName(item: MediaItem): string {
	if (item.type === 'episode' && item.seriesTitle) {
		return episodeFileName(item, item.seriesTitle, DEFAULT_PATTERN);
	}
	const year = item.year ? ` (${item.year})` : '';
	return `${safeName(item.title)}${year}`;
}

/** Target of a single download, relative to the download directory. */
export function singleTarget(
	item: MediaItem,
	folders: LibraryFolders,
	folder: LibraryFolder,
	fileName: string
): string {
	if (folder === 'shows' && item.seriesTitle) {
		return `${folders.shows}/${safeName(item.seriesTitle)}/${seasonFolder(item)}/${fileName}.mp4`;
	}
	return `${folders[folder]}/${fileName}/${fileName}.mp4`;
}

/** Jellyfin uses "Season 03" for numbered seasons and "Season 2024" for date based shows. */
function seasonFolder(item: MediaItem): string {
	if (item.season !== null) return `Season ${pad(item.season)}`;
	const year = item.airedAt?.slice(0, 4);
	return year ? `Season ${year}` : 'Season 00';
}

function episodeFileName(item: MediaItem, seriesTitle: string, pattern: string): string {
	// Episodes without numbers are named by air date, which Jellyfin understands as well
	if (item.season === null || item.episode === null) {
		// The id without its source: colons are not allowed in file names
		const date = item.airedAt?.slice(0, 10) ?? splitItemKey(item.id).nativeId;
		return safeName(`${seriesTitle} - ${date} - ${item.title}`);
	}
	const name = pattern
		.replaceAll('{Serie}', safeName(seriesTitle))
		.replaceAll('{Staffel}', pad(item.season))
		.replaceAll('{Folge}', pad(item.episode))
		.replaceAll('{Titel}', safeName(item.title));
	return name.slice(0, MAX_NAME_LENGTH).replace(/[.\s]+$/, '');
}

interface PlannedEpisode {
	episode: MediaItem;
	/** Relative to the series folder */
	file: string;
	target: string;
	skipped: boolean;
	/** True if an existing download will be replaced */
	overwrite: boolean;
	note: string | null;
}

export interface SeriesPlan {
	rows: PlannedEpisode[];
	selected: PlannedEpisode[];
	problem: string | null;
}

export function planSeries(
	episodes: MediaItem[],
	naming: SeriesNaming,
	folders: LibraryFolders,
	known: { library: ReadonlySet<string>; pending: ReadonlySet<string> }
): SeriesPlan {
	const rows = episodes.map((episode): PlannedEpisode => {
		const name = episodeFileName(episode, naming.seriesTitle, naming.pattern);
		const file = `${naming.seasonFolders ? `${seasonFolder(episode)}/` : ''}${name}.mp4`;
		const pending = known.pending.has(episode.id);
		const present = known.library.has(episode.id);
		const skipped = pending || (present && naming.skipExisting);
		let note: string | null = null;
		if (pending) note = 'schon in der Warteschlange';
		else if (present) note = skipped ? 'schon in Jellyfin' : 'wird überschrieben';
		return {
			episode,
			file,
			target: `${folders.shows}/${naming.seriesFolder}/${file}`,
			skipped,
			overwrite: present && !skipped,
			note
		};
	});
	const selected = rows.filter((row) => !row.skipped);
	return { rows, selected, problem: seriesProblem(naming, selected) };
}

function seriesProblem(naming: SeriesNaming, selected: PlannedEpisode[]): string | null {
	const folder = nameProblem(naming.seriesFolder);
	if (folder) return `Serienordner: ${folder}`;
	if (!naming.seriesTitle.trim()) return 'Gib einen Serientitel ein.';
	if (!naming.pattern.trim()) return 'Gib ein Dateinamen-Schema ein.';
	if (FORBIDDEN_IN_NAME.test(naming.pattern)) {
		return `Das Schema darf diese Zeichen nicht enthalten: ${FORBIDDEN_CHARS_HINT}`;
	}
	const targets = new Set(selected.map((row) => row.target.toLowerCase()));
	if (targets.size < selected.length) {
		return 'Mehrere Folgen bekämen denselben Dateinamen. Ergänze {Folge} im Schema.';
	}
	const invalid = selected.find((row) => nameProblem(row.file.split('/').at(-1) ?? ''));
	return invalid ? `Ungültiger Dateiname: ${invalid.file}` : null;
}
