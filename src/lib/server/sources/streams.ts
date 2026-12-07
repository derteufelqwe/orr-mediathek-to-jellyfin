/** Building the stream list the same way for every source. */
import { compareQuality } from '../../shared/quality.ts';
import type { AudioTrack } from '../../shared/types.ts';
import { parseMasterPlaylist, type HlsMaster, type HlsVariant } from '../hls.ts';
import type { SourceHttp } from './http.ts';
import type { ResolvedQuality, ResolvedStreams, Stream } from './source.ts';

export const hasTrack = (stream: Stream, audio: AudioTrack): boolean =>
	Boolean(stream.kind === 'hls' ? stream.tracks[audio] : stream.urls[audio]);

/** One resolution of an adaptive stream; its size follows from the bit rate. */
export function hlsQuality(
	variant: HlsVariant,
	durationSeconds: number | null,
	tracks: Extract<Stream, { kind: 'hls' }>['tracks']
): ResolvedQuality {
	return {
		id: variant.label,
		kind: 'hls',
		height: variant.height,
		sizeBytes: durationSeconds
			? Math.round((variant.averageBandwidth / 8) * durationSeconds)
			: null,
		stream: { kind: 'hls', tracks }
	};
}

export function resolvedStreams(
	qualities: ResolvedQuality[],
	captionsUrl: string | null,
	durationSeconds: number | null
): ResolvedStreams {
	const described = qualities.some(({ stream }) => hasTrack(stream, 'ad'));
	return {
		qualities: [...qualities].sort(compareQuality),
		audioTracks: described ? ['main', 'ad'] : ['main'],
		captionsUrl,
		durationSeconds
	};
}

/** Null if the playlist cannot be loaded, for sources whose direct files still work then. */
export async function loadMaster(client: SourceHttp, url: string): Promise<HlsMaster | null> {
	const playlist = await client.getText(url).catch(() => null);
	return playlist ? parseMasterPlaylist(playlist, url) : null;
}
