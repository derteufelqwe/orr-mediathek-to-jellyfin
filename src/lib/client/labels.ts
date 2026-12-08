import { count } from '#lib/shared/format.ts';
import { episodeCode } from '#lib/shared/naming.ts';
import type { Job, LibraryFolder, MediaItem, MediaType } from '#lib/shared/types.ts';

export const TYPE_LABELS: Record<MediaType, string> = {
	series: 'Serie',
	film: 'Film',
	episode: 'Folge',
	clip: 'Clip'
};

export const episodeCount = (n: number): string => count(n, 'Folge', 'Folgen');
export const seasonCount = (n: number): string => count(n, 'Staffel', 'Staffeln');

/** The line under a title that says what it is. */
export function itemSubtitle(item: MediaItem): string {
	const type = TYPE_LABELS[item.type];
	if (item.type === 'series') return item.channel ? `${type}, ${item.channel}` : type;
	if (item.type === 'film') return [type, item.genre, item.year].filter(Boolean).join(', ');
	const parts = [item.seriesTitle, episodeCode(item)];
	if (item.type === 'clip') parts.unshift(type);
	return parts.filter(Boolean).join(', ') || TYPE_LABELS.episode;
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

const CODEC_LABELS: Record<string, string> = {
	h264: 'H.264',
	hevc: 'H.265',
	av1: 'AV1',
	vp9: 'VP9',
	mpeg2video: 'MPEG-2'
};

export const codecLabel = (codec: string): string => CODEC_LABELS[codec] ?? codec.toUpperCase();

/** What a job got or asks for, and what processing does to it */
export function jobQuality(job: Job): string {
	const { source, videoCodec, transcoded } = job;
	const quality =
		source.kind === 'mediathek'
			? qualityLabel(job.resolvedQuality ?? source.options.quality)
			: null;
	const codec = videoCodec && codecLabel(videoCodec);
	const conversion = codec && transcoded ? `${codec} → H.265` : codec;
	return [quality, conversion].filter(Boolean).join(', ') || 'Upload';
}

/** The line under a job's title */
export function jobSubtitle({ source, series }: Job): string {
	if (source.kind === 'mediathek') return itemSubtitle(source.item);
	return series ? `Upload, ${series.title}` : 'Upload, Film';
}

/** What an active or paused job is doing */
export function activityLabel({ stage, waiting, transcoded }: Job): string {
	if (stage === 'download') return 'Wird geladen';
	if (stage === 'upload') return waiting ? 'Wartet auf Browser' : 'Wird hochgeladen';
	if (waiting) return 'Wartet auf Transcoder';
	if (transcoded === null) return 'Wird geprüft';
	return transcoded ? 'Wird transcodiert' : 'Wird kopiert';
}

/** The stations of a job, in order */
export function stageSteps({ source, transcoded }: Job): string[] {
	const first = source.kind === 'upload' ? 'Upload' : 'Download';
	let second = 'Verarbeiten';
	if (transcoded !== null) second = transcoded ? 'Transcodieren' : 'Kopieren';
	return [first, second, 'Fertig'];
}
