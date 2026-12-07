/** NFO files in the Kodi format that Jellyfin reads. */
import type { MediaItem, Metadata } from '../../shared/types.ts';

const escape = (value: string) =>
	value
		// Control characters are not allowed in XML
		.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;');

type Field = [tag: string, value: string | number | null | undefined];

function document(root: string, fields: Field[]): string {
	const body = fields
		.filter(([, value]) => value !== null && value !== undefined && value !== '')
		.map(([tag, value]) => `\t<${tag}>${escape(String(value))}</${tag}>`);
	return [
		'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
		`<${root}>`,
		...body,
		`</${root}>`,
		''
	].join('\n');
}

const common = (item: MediaItem, metadata: Metadata): Field[] => [
	['title', metadata.title],
	['plot', metadata.plot],
	['year', metadata.year],
	['genre', metadata.genre],
	// Whole minutes; very short clips have none
	['runtime', Math.round((item.durationSeconds ?? 0) / 60) || null],
	['mpaa', item.fsk === null ? null : `FSK ${item.fsk}`],
	['studio', item.channel]
];

export const movieNfo = (item: MediaItem, metadata: Metadata): string =>
	document('movie', common(item, metadata));

export const episodeNfo = (item: MediaItem, metadata: Metadata, showTitle: string): string =>
	document('episodedetails', [
		...common(item, metadata),
		['showtitle', showTitle],
		['season', item.season],
		['episode', item.episode],
		['aired', item.airedAt?.slice(0, 10)]
	]);

export const tvShowNfo = (title: string, description: string): string =>
	document('tvshow', [
		['title', title],
		['plot', description]
	]);
