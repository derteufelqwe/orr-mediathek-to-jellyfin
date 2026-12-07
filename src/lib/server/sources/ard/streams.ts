/**
 * The ARD offers a separate address per audio version: an HLS playlist with all
 * resolutions and one MP4 file per resolution.
 */
import { AUDIO_TRACKS, type AudioTrack } from '../../../shared/types.ts';
import { AppError, noStream } from '../../errors.ts';
import { pickAudio, type HlsMaster, type HlsVariant } from '../../hls.ts';
import { httpsOnly } from '../items.ts';
import type { AdaptiveTrack, ResolvedQuality, ResolvedStreams } from '../source.ts';
import { hlsQuality, loadMaster, resolvedStreams } from '../streams.ts';
import type { ArdClient } from './client.ts';
import type { RawItemPage, RawMedia, RawMediaCollection } from './raw-types.ts';

const isPlaylist = (media: RawMedia) => media.mimeType === 'application/vnd.apple.mpegurl';

/** The media of the normal picture, per audio track. Sign language is left out. */
function mediaByTrack(collection: RawMediaCollection): Record<AudioTrack, RawMedia[]> {
	const media = (collection.streams?.find((stream) => stream.kind === 'main')?.media ?? []).filter(
		(entry) => httpsOnly(entry.url)
	);
	const ofKind = (kind: string) =>
		media.filter((entry) => (entry.audios?.[0]?.kind ?? 'standard') === kind);

	const standard = ofKind('standard');
	const german = standard.filter((entry) => entry.audios?.[0]?.languageCode === 'deu');
	return { main: german.length ? german : standard, ad: ofKind('audio-description') };
}

/**
 * How one resolution is played from a playlist. Most carry the audio inside the video; a
 * few list it separately, and then it has to be fetched too.
 */
const playedFrom = (variant: HlsVariant, master: HlsMaster, audio: AudioTrack): AdaptiveTrack => ({
	video: variant.url,
	audio: pickAudio(master, audio)?.url
});

/** The described version: from a playlist of its own, or a rendition in the main one */
function describedTrack(
	variant: HlsVariant,
	main: HlsMaster,
	described: HlsMaster | undefined
): AdaptiveTrack | undefined {
	const own = described?.variants.find((entry) => entry.label === variant.label);
	if (described && own) return playedFrom(own, described, 'main');
	if (main.audio.some((entry) => entry.isAudioDescription)) return playedFrom(variant, main, 'ad');
	return undefined;
}

function captions(collection: RawMediaCollection): string | null {
	for (const kind of ['normal', 'closed-captions']) {
		const url = collection.subtitles
			?.find((entry) => entry.kind === kind && entry.languageCode === 'deu')
			?.sources?.find((source) => source.kind === 'webvtt')?.url;
		if (httpsOnly(url)) return httpsOnly(url);
	}
	return null;
}

/** One MP4 file per resolution */
function fileQualities(media: Record<AudioTrack, RawMedia[]>): ResolvedQuality[] {
	const files = new Map<number, ResolvedQuality>();
	for (const entry of media.main) {
		const height = entry.maxVResolutionPx;
		if (entry.mimeType !== 'video/mp4' || !height || files.has(height)) continue;
		const ad = media.ad.find(
			(other) => other.mimeType === 'video/mp4' && other.maxVResolutionPx === height
		);
		files.set(height, {
			id: `mp4-${height}p`,
			kind: 'file',
			height,
			sizeBytes: null,
			stream: { kind: 'file', urls: { main: entry.url, ad: ad?.url }, extension: '.mp4' }
		});
	}
	return [...files.values()];
}

export function buildStreams(
	collection: RawMediaCollection,
	masters: Partial<Record<AudioTrack, HlsMaster>>
): ResolvedStreams {
	const durationSeconds = collection.meta?.durationSeconds ?? null;
	const { main, ad } = masters;

	const adaptive = main
		? main.variants.map((variant) =>
				hlsQuality(variant, durationSeconds, {
					main: playedFrom(variant, main, 'main'),
					ad: describedTrack(variant, main, ad)
				})
			)
		: [];

	return resolvedStreams(
		[...adaptive, ...fileQualities(mediaByTrack(collection))],
		captions(collection),
		durationSeconds
	);
}

export async function resolveStreams(client: ArdClient, id: string): Promise<ResolvedStreams> {
	const page = await client.getJson<RawItemPage>(
		`/page-gateway/pages/ard/item/${id}?devicetype=pc&embedded=true`
	);
	const player = page.widgets?.[0];
	const collection = player?.mediaCollection?.embedded;
	if (!collection?.streams?.length) {
		if (player?.blockedByFsk) {
			throw new AppError('Wegen Jugendschutz ist dieser Titel erst ab 22 Uhr abrufbar.', 400);
		}
		throw noStream();
	}

	const media = mediaByTrack(collection);
	const masters: Partial<Record<AudioTrack, HlsMaster>> = {};
	await Promise.all(
		AUDIO_TRACKS.map(async (track) => {
			const url = media[track].find(isPlaylist)?.url;
			// Without the playlist, the direct files still work
			const master = url ? await loadMaster(client, url) : null;
			if (master) masters[track] = master;
		})
	);
	return buildStreams(collection, masters);
}
