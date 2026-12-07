import { episodeCode } from '#lib/shared/naming.ts';
import type { LibraryFolder, MediaItem } from '#lib/shared/types.ts';

/** The line under a title that says what it is. */
export function itemSubtitle(item: MediaItem): string {
	if (item.type === 'series') return item.channel ? `Serie, ${item.channel}` : 'Serie';
	if (item.type === 'film') {
		return ['Film', item.genre, item.year].filter(Boolean).join(', ');
	}
	const parts = [item.seriesTitle, episodeCode(item)];
	if (item.type === 'clip') parts.unshift('Clip');
	return parts.filter(Boolean).join(', ') || 'Folge';
}

export const FOLDER_LABELS: Record<LibraryFolder, string> = {
	movies: 'Filme',
	shows: 'Serien',
	clips: 'Clips'
};

export const seasonLabel = (season: number | null): string =>
	season === null ? 'Weitere Folgen' : `Staffel ${season}`;

const FILE_QUALITY_LABELS: Record<string, string> = {
	uhd: 'Ultra HD',
	fhd: 'Full HD',
	hd: 'HD',
	veryhigh: 'Sehr hoch',
	high: 'Hoch',
	med: 'Mittel',
	low: 'Niedrig'
};

export const qualityLabel = (id: string): string => {
	if (id === 'best') return 'Beste';
	if (id.startsWith('mp4-')) return `MP4 ${id.slice(4)}`;
	return FILE_QUALITY_LABELS[id] ?? id;
};
