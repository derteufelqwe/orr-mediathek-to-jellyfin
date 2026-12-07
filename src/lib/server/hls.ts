/** Minimal reader for HLS master and media playlists. */

export interface HlsVariant {
	/** "1080p50", "540p" */
	label: string;
	height: number;
	bandwidth: number;
	averageBandwidth: number;
	url: string;
}

export interface HlsAudio {
	name: string;
	isDefault: boolean;
	isAudioDescription: boolean;
	url: string;
}

export interface HlsMaster {
	/** One entry per label, best first */
	variants: HlsVariant[];
	audio: HlsAudio[];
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

export function parseMasterPlaylist(playlist: string, masterUrl: string): HlsMaster {
	const lines = playlist.split(/\r?\n/).map((line) => line.trim());
	const variants = new Map<string, HlsVariant>();
	const audio = new Map<string, HlsAudio>();

	lines.forEach((line, index) => {
		if (line.startsWith('#EXT-X-MEDIA:')) {
			const attrs = attributes(line);
			const uri = attrs.get('URI');
			if (attrs.get('TYPE') !== 'AUDIO' || !uri) return;
			const name = attrs.get('NAME') ?? '';
			audio.set(name, {
				name,
				isDefault: attrs.get('DEFAULT') === 'YES',
				isAudioDescription: /deskription|description/i.test(name),
				url: new URL(uri, masterUrl).href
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
		if (bandwidth <= (variants.get(label)?.bandwidth ?? 0)) return;

		variants.set(label, {
			label,
			height,
			bandwidth,
			averageBandwidth: Number(attrs.get('AVERAGE-BANDWIDTH')) || bandwidth,
			url: new URL(target, masterUrl).href
		});
	});

	return {
		variants: [...variants.values()].sort((a, b) => b.bandwidth - a.bandwidth),
		audio: [...audio.values()]
	};
}
