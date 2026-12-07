/**
 * The ARD offers a separate address per audio version: an HLS playlist with all
 * resolutions and one MP4 file per resolution.
 */
import { compareQuality } from '../../../shared/quality.ts';
import type { AudioTrack } from '../../../shared/types.ts';
import { AppError } from '../../errors.ts';
import { parseMasterPlaylist, type HlsMaster, type HlsVariant } from '../../hls.ts';
import {
	availableTracks,
	type AdaptiveTrack,
	type ResolvedQuality,
	type ResolvedStreams
} from '../source.ts';
import type { ArdClient } from './client.ts';
import type { RawItemPage, RawMedia, RawMediaCollection } from './raw-types.ts';

const isPlaylist = (media: RawMedia) => media.mimeType === 'application/vnd.apple.mpegurl';

/** The media of the normal picture, per audio track. Sign language is left out. */
export function mediaByTrack(collection: RawMediaCollection): Record<AudioTrack, RawMedia[]> {
	const media = (collection.streams?.find((stream) => stream.kind === 'main')?.media ?? []).filter(
		(entry) => entry.url?.startsWith('https://')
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
function adaptive(variant: HlsVariant, master: HlsMaster, described: boolean): AdaptiveTrack {
	const renditions = master.audio.filter((entry) => entry.isAudioDescription === described);
	const rendition = renditions.find((entry) => entry.isDefault) ?? renditions[0];
	return { video: variant.url, audio: rendition?.url };
}

function captions(collection: RawMediaCollection): string | null {
	for (const kind of ['normal', 'closed-captions']) {
		const url = collection.subtitles
			?.find((entry) => entry.kind === kind && entry.languageCode === 'deu')
			?.sources?.find((source) => source.kind === 'webvtt')?.url;
		if (url?.startsWith('https://')) return url;
	}
	return null;
}

export function buildStreams(
	collection: RawMediaCollection,
	masters: Partial<Record<AudioTrack, HlsMaster>>
): ResolvedStreams {
	const media = mediaByTrack(collection);
	const durationSeconds = collection.meta?.durationSeconds ?? null;

	const streams: ResolvedQuality[] = (masters.main?.variants ?? []).map((variant) => {
		const main = masters.main as HlsMaster;
		const adVariant = masters.ad?.variants.find((entry) => entry.label === variant.label);
		let ad: AdaptiveTrack | undefined;
		if (masters.ad && adVariant) ad = adaptive(adVariant, masters.ad, false);
		else if (main.audio.some((entry) => entry.isAudioDescription)) {
			ad = adaptive(variant, main, true);
		}
		return {
			id: variant.label,
			kind: 'hls',
			height: variant.height,
			sizeBytes: durationSeconds
				? Math.round((variant.averageBandwidth / 8) * durationSeconds)
				: null,
			stream: { kind: 'hls', tracks: { main: adaptive(variant, main, false), ad } }
		};
	});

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

	const qualities = [...streams, ...files.values()].sort(compareQuality);
	return {
		qualities,
		audioTracks: availableTracks(qualities),
		captionsUrl: captions(collection),
		durationSeconds
	};
}

export async function resolveStreams(client: ArdClient, id: string): Promise<ResolvedStreams> {
	const page = await client.getJson<RawItemPage>(
		`/page-gateway/pages/ard/item/${id}?devicetype=pc&embedded=true`
	);
	const player = page.widgets?.[0];
	const collection = player?.mediaCollection?.embedded;
	if (!collection?.streams?.length) {
		if (player?.blockedByFsk) {
			throw new AppError('Wegen Jugendschutz ist dieser Titel erst ab 22 Uhr abrufbar.');
		}
		throw new AppError('Zu diesem Titel gibt es kein abspielbares Video.', 404);
	}

	const media = mediaByTrack(collection);
	const masters: Partial<Record<AudioTrack, HlsMaster>> = {};
	await Promise.all(
		(['main', 'ad'] as const).map(async (track) => {
			const url = media[track].find(isPlaylist)?.url;
			if (!url) return;
			// Without the playlist, the direct files still work
			const playlist = await client.getText(url).catch(() => null);
			if (playlist) masters[track] = parseMasterPlaylist(playlist, url);
		})
	);
	return buildStreams(collection, masters);
}
