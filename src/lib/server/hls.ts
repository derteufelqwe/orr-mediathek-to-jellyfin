/** Minimal reader for HLS master and media playlists. */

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

export interface HlsAudio {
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

/** The German rendition with or without audio description, else another language's. */
export function pickAudio(master: HlsMaster, described: boolean): HlsAudio | undefined {
	const fitting = master.audio.filter(
		(entry) => entry.isAudioDescription === described && !entry.isClearSpeech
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

export interface HlsSegment {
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
	const lines = playlist.split(/\r?\n/).map((line) => line.trim());
	if (!lines.includes('#EXT-X-ENDLIST')) return null;

	const segments: HlsSegment[] = [];
	let duration = 0;
	for (const line of lines) {
		if (line.startsWith('#')) {
			if (line.startsWith('#EXTINF:')) duration = Number.parseFloat(line.slice(8)) || 0;
			else if (line.startsWith('#EXT-X-KEY:')) {
				if (attributes(line).get('METHOD') !== 'NONE') return null;
			} else if (line.startsWith('#EXT-X-BYTERANGE') || line.includes('URI=')) return null;
		} else if (line) {
			const url = new URL(line, playlistUrl);
			if (url.protocol !== 'https:') return null;
			segments.push({ url: url.href, duration });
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
	const lines = playlist.split(/\r?\n/).map((line) => line.trim());
	if (!lines.includes('#EXT-X-ENDLIST')) return null;

	let file: string | null = null;
	let end = 0;
	let segments = 0;
	let pending: string | null = null;
	/** Takes the next piece, written "length" or "length@offset", if it follows directly */
	const take = (uri: string, range: string | null | undefined): boolean => {
		const match = /^(\d+)(?:@(\d+))?$/.exec(range ?? '');
		const url = new URL(uri, playlistUrl);
		if (!match || url.protocol !== 'https:' || (file && url.href !== file)) return false;
		if (match[2] !== undefined && Number(match[2]) !== end) return false;
		file = url.href;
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

export function parseMasterPlaylist(playlist: string, masterUrl: string): HlsMaster {
	const lines = playlist.split(/\r?\n/).map((line) => line.trim());
	const variants = new Map<string, HlsVariant>();
	const audio = new Map<string, HlsAudio>();
	const subtitles: HlsSubtitle[] = [];

	lines.forEach((line, index) => {
		if (line.startsWith('#EXT-X-MEDIA:')) {
			const attrs = attributes(line);
			const uri = attrs.get('URI');
			if (!uri) return;
			const name = attrs.get('NAME') ?? '';
			const language = attrs.get('LANGUAGE') ?? '';
			const url = new URL(uri, masterUrl).href;
			if (attrs.get('TYPE') === 'SUBTITLES') {
				subtitles.push({ name, language, forced: attrs.get('FORCED') === 'YES', url });
			}
			if (attrs.get('TYPE') !== 'AUDIO') return;
			const traits = attrs.get('CHARACTERISTICS') ?? '';
			audio.set(name, {
				name,
				language,
				isDefault: attrs.get('DEFAULT') === 'YES',
				isAudioDescription:
					/deskription|description/i.test(name) || traits.includes('describes-video'),
				isClearSpeech:
					/klare sprache/i.test(name) || traits.includes('enhances-speech-intelligibility'),
				url
			});
		}
		if (!line.startsWith('#EXT-X-STREAM-INF:')) return;

		const attrs = attributes(line);
		const resolution = /^(\d+)x(\d+)$/.exec(attrs.get('RESOLUTION') ?? '');
		const target = lines.slice(index + 1).find((next) => next && !next.startsWith('#'));
		if (!resolution || !target) return;

		const width = Number(resolution[1]);
		const height = Number(resolution[2]);
		const fps = Math.round(Number(attrs.get('FRAME-RATE') ?? 0));
		const label = fps > 30 ? `${height}p${fps}` : `${height}p`;
		const bandwidth = Number(attrs.get('BANDWIDTH')) || width * height;
		const variant: HlsVariant = {
			label,
			height,
			bandwidth,
			averageBandwidth: Number(attrs.get('AVERAGE-BANDWIDTH')) || bandwidth,
			codecs: attrs.get('CODECS') ?? '',
			url: new URL(target, masterUrl).href
		};
		if (preferred(variant, variants.get(label))) variants.set(label, variant);
	});

	return {
		variants: [...variants.values()].sort((a, b) => b.bandwidth - a.bandwidth),
		audio: [...audio.values()],
		subtitles
	};
}
