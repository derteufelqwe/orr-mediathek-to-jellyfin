/** Minimal reader for HLS master and media playlists. */
import type { AudioTrack } from '../shared/types.ts';

export interface HlsVariant {
	/** "1080p50", "540p" */
	label: string;
	height: number;
	bandwidth: number;
	averageBandwidth: number;
	/** As the playlist declares them, e.g. "avc1.640028,mp4a.40.2" */
	codecs: string;
	url: string;
}

interface HlsAudio {
	name: string;
	/** "de", "fra"; empty if the playlist does not say */
	language: string;
	isDefault: boolean;
	isAudioDescription: boolean;
	/** A mix with the dialogue raised above the background */
	isClearSpeech: boolean;
	url: string;
}

export interface HlsSubtitle {
	name: string;
	language: string;
	/** Only covers passages in another language */
	forced: boolean;
	/** A playlist, not the subtitle file itself */
	url: string;
}

export interface HlsMaster {
	/** One entry per label, best first */
	variants: HlsVariant[];
	audio: HlsAudio[];
	subtitles: HlsSubtitle[];
}

export const isGerman = (language: string): boolean => /^(de|deu|ger)\b/i.test(language);

const playlistLines = (playlist: string): string[] =>
	playlist.split(/\r?\n/).map((line) => line.trim());

const isUri = (line: string) => line !== '' && !line.startsWith('#');

/** The addresses a playlist lists, as written */
export const playlistUris = (playlist: string): string[] => playlistLines(playlist).filter(isUri);

/** The absolute address, or null if it is not an HTTPS one */
export function resolveHttps(reference: string, base: string): string | null {
	const url = new URL(reference, base);
	return url.protocol === 'https:' ? url.href : null;
}

/** The lines of a playlist that is complete, which live streams are not */
function finishedLines(playlist: string): string[] | null {
	const lines = playlistLines(playlist);
	return lines.includes('#EXT-X-ENDLIST') ? lines : null;
}

/** The German rendition with or without audio description, else another language's. */
export function pickAudio(master: HlsMaster, track: AudioTrack): HlsAudio | undefined {
	const fitting = master.audio.filter(
		(entry) => entry.isAudioDescription === (track === 'ad') && !entry.isClearSpeech
	);
	const german = fitting.filter((entry) => isGerman(entry.language));
	const choice = german.length ? german : fitting;
	return choice.find((entry) => entry.isDefault) ?? choice[0];
}

function attributes(line: string): Map<string, string> {
	const body = line.slice(line.indexOf(':') + 1);
	return new Map(
		[...body.matchAll(/([A-Z0-9-]+)=("[^"]*"|[^,]*)/g)].map((match) => [
			match[1] as string,
			(match[2] as string).replace(/^"|"$/g, '')
		])
	);
}

interface HlsSegment {
	url: string;
	/** Seconds */
	duration: number;
}

export interface HlsMedia {
	/** The playlist as read, to build a local copy of it */
	lines: string[];
	/** In the order of the segment lines */
	segments: HlsSegment[];
}

const MAX_SEGMENTS = 20_000;

/**
 * Reads a media playlist whose segments can be downloaded one by one. Returns null for
 * anything else (live, encrypted, byte ranges, fragmented MP4), which is left to ffmpeg.
 */
export function parseMediaPlaylist(playlist: string, playlistUrl: string): HlsMedia | null {
	const lines = finishedLines(playlist);
	if (!lines) return null;

	const segments: HlsSegment[] = [];
	let duration = 0;
	for (const line of lines) {
		if (line.startsWith('#')) {
			if (line.startsWith('#EXTINF:')) duration = Number.parseFloat(line.slice(8)) || 0;
			else if (line.startsWith('#EXT-X-KEY:')) {
				if (attributes(line).get('METHOD') !== 'NONE') return null;
			} else if (line.startsWith('#EXT-X-BYTERANGE') || line.includes('URI=')) return null;
		} else if (line) {
			const url = resolveHttps(line, playlistUrl);
			if (!url) return null;
			segments.push({ url, duration });
			duration = 0;
		}
	}
	if (!segments.length || segments.length > MAX_SEGMENTS) return null;
	return { lines, segments };
}

export interface SingleFile {
	url: string;
	bytes: number;
}

/**
 * Reads a media playlist whose segments are consecutive pieces of one file, as in
 * fragmented MP4. That file can then simply be downloaded as a whole. Null otherwise.
 */
export function parseSingleFilePlaylist(playlist: string, playlistUrl: string): SingleFile | null {
	const lines = finishedLines(playlist);
	if (!lines) return null;

	let file: string | null = null;
	let end = 0;
	let segments = 0;
	let pending: string | null = null;
	/** Takes the next piece, written "length" or "length@offset", if it follows directly */
	const take = (uri: string, range: string | null | undefined): boolean => {
		const match = /^(\d+)(?:@(\d+))?$/.exec(range ?? '');
		const url = resolveHttps(uri, playlistUrl);
		if (!match || !url || (file && url !== file)) return false;
		if (match[2] !== undefined && Number(match[2]) !== end) return false;
		file = url;
		end += Number(match[1]);
		return true;
	};

	for (const line of lines) {
		if (line.startsWith('#EXT-X-KEY:')) {
			if (attributes(line).get('METHOD') !== 'NONE') return null;
		} else if (line.startsWith('#EXT-X-MAP:')) {
			const attrs = attributes(line);
			const uri = attrs.get('URI');
			// The header has to be the file's start
			if (end || !uri || !take(uri, attrs.get('BYTERANGE'))) return null;
		} else if (line.startsWith('#EXT-X-BYTERANGE:')) {
			pending = line.slice('#EXT-X-BYTERANGE:'.length);
		} else if (line && !line.startsWith('#')) {
			if (!end || !take(line, pending) || ++segments > MAX_SEGMENTS) return null;
			pending = null;
		}
	}
	return file && segments ? { url: file, bytes: end } : null;
}

/** H.265 plays on fewer devices than H.264 */
const isHevc = (codecs: string) => /\b(hvc1|hev1)\b/.test(codecs);

function preferred(candidate: HlsVariant, current: HlsVariant | undefined): boolean {
	if (!current) return true;
	if (isHevc(candidate.codecs) !== isHevc(current.codecs)) return !isHevc(candidate.codecs);
	return candidate.bandwidth > current.bandwidth;
}

function readAudio(attrs: Map<string, string>, url: string): HlsAudio {
	const name = attrs.get('NAME') ?? '';
	const traits = attrs.get('CHARACTERISTICS') ?? '';
	return {
		name,
		language: attrs.get('LANGUAGE') ?? '',
		isDefault: attrs.get('DEFAULT') === 'YES',
		isAudioDescription: /deskription|description/i.test(name) || traits.includes('describes-video'),
		isClearSpeech:
			/klare sprache/i.test(name) || traits.includes('enhances-speech-intelligibility'),
		url
	};
}

function readSubtitle(attrs: Map<string, string>, url: string): HlsSubtitle {
	return {
		name: attrs.get('NAME') ?? '',
		language: attrs.get('LANGUAGE') ?? '',
		forced: attrs.get('FORCED') === 'YES',
		url
	};
}

/** Null for variants without a picture size, such as audio only ones */
function readVariant(attrs: Map<string, string>, url: string): HlsVariant | null {
	const resolution = /^(\d+)x(\d+)$/.exec(attrs.get('RESOLUTION') ?? '');
	if (!resolution) return null;
	const width = Number(resolution[1]);
	const height = Number(resolution[2]);
	const fps = Math.round(Number(attrs.get('FRAME-RATE') ?? 0));
	const bandwidth = Number(attrs.get('BANDWIDTH')) || width * height;
	return {
		label: fps > 30 ? `${height}p${fps}` : `${height}p`,
		height,
		bandwidth,
		averageBandwidth: Number(attrs.get('AVERAGE-BANDWIDTH')) || bandwidth,
		codecs: attrs.get('CODECS') ?? '',
		url
	};
}

export function parseMasterPlaylist(playlist: string, masterUrl: string): HlsMaster {
	const lines = playlistLines(playlist);
	const variants = new Map<string, HlsVariant>();
	const audio = new Map<string, HlsAudio>();
	const subtitles: HlsSubtitle[] = [];
	const absolute = (reference: string) => new URL(reference, masterUrl).href;

	for (const [index, line] of lines.entries()) {
		if (line.startsWith('#EXT-X-MEDIA:')) {
			const attrs = attributes(line);
			const uri = attrs.get('URI');
			if (!uri) continue;
			if (attrs.get('TYPE') === 'SUBTITLES') subtitles.push(readSubtitle(attrs, absolute(uri)));
			if (attrs.get('TYPE') === 'AUDIO') {
				const rendition = readAudio(attrs, absolute(uri));
				audio.set(rendition.name, rendition);
			}
		} else if (line.startsWith('#EXT-X-STREAM-INF:')) {
			const target = lines.slice(index + 1).find(isUri);
			const variant = target ? readVariant(attributes(line), absolute(target)) : null;
			if (variant && preferred(variant, variants.get(variant.label))) {
				variants.set(variant.label, variant);
			}
		}
	}

	return {
		variants: [...variants.values()].sort((a, b) => b.bandwidth - a.bandwidth),
		audio: [...audio.values()],
		subtitles
	};
}
