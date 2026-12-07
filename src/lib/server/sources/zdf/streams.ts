/** Port of the reference tool's stream resolution (PTMD documents and quality options). */
import type { AudioTrack } from '../../../shared/types.ts';
import { noStream } from '../../errors.ts';
import type { HlsMaster } from '../../hls.ts';
import { httpsOnly } from '../items.ts';
import type { ResolvedQuality, ResolvedStreams } from '../source.ts';
import { hlsQuality, loadMaster, resolvedStreams } from '../streams.ts';
import { API_ORIGIN, type ZdfClient } from './client.ts';
import { PTMD_TEMPLATE, TARGET, type RawDocument, type RawPtmd } from './raw-types.ts';

const PLAYER_ID = 'ngplayer_2_4';

export function ptmdUrl(document: RawDocument): string {
	const video = document.mainVideoContent?.[TARGET];
	const stream = video?.streams?.default;
	const template = stream?.[PTMD_TEMPLATE] ?? video?.[PTMD_TEMPLATE];
	if (template) return new URL(template.replace('{playerId}', PLAYER_ID), API_ORIGIN).href;
	const extId = stream?.extId ?? video?.extId;
	if (extId) return `${API_ORIGIN}/tmd/2/${PLAYER_ID}/vod/ptmd/mediathek/${extId}`;
	throw noStream();
}

interface Candidate {
	url: string;
	score: number;
}

/**
 * Port of `list_quality_options`: per quality name, prefer progressive over adaptive,
 * then MP4, then WebM.
 */
export function listQualityUrls(ptmd: RawPtmd, audio: AudioTrack): Map<string, Candidate> {
	const best = new Map<string, Candidate>();
	const formats = (ptmd.priorityList ?? []).flatMap((entry) => entry.formitaeten ?? []);

	for (const format of formats) {
		for (const quality of format.qualities ?? []) {
			const tracks = quality.audio?.tracks ?? [];
			const track =
				audio === 'main'
					? (tracks.find((entry) => entry.class === 'main') ?? tracks[0])
					: tracks.find((entry) => entry.class === audio);
			const url = httpsOnly(track?.uri);
			if (!quality.quality || !url) continue;

			const score =
				(format.isAdaptive ? 0 : 4) +
				(format.mimeType === 'video/mp4' ? 2 : 0) +
				(format.mimeType === 'video/webm' ? 1 : 0);
			if (score > (best.get(quality.quality)?.score ?? -1)) {
				best.set(quality.quality, { url, score });
			}
		}
	}
	return best;
}

const isPlaylist = (url: string) => url.toLowerCase().includes('.m3u8');

function fileExtension(url: string): '.mp4' | '.webm' {
	return new URL(url).pathname.toLowerCase().endsWith('.webm') ? '.webm' : '.mp4';
}

/** Combines the direct files with the resolutions of the adaptive master playlist. */
export function buildStreams(ptmd: RawPtmd, master: HlsMaster | null): ResolvedStreams {
	const main = listQualityUrls(ptmd, 'main');
	const described = listQualityUrls(ptmd, 'ad');
	const durationMs = ptmd.attributes?.duration?.value;
	const durationSeconds = durationMs ? Math.round(durationMs / 1000) : null;

	const adRendition = master?.audio.find((entry) => entry.isAudioDescription);
	const mainRenditions = master?.audio.filter((entry) => !entry.isAudioDescription) ?? [];
	const mainRendition = mainRenditions.find((entry) => entry.isDefault) ?? mainRenditions[0];

	const adaptive = (master?.variants ?? []).map((variant) =>
		hlsQuality(variant, durationSeconds, {
			main: { video: variant.url, audio: mainRendition?.url },
			ad: adRendition ? { video: variant.url, audio: adRendition.url } : undefined
		})
	);

	const files: ResolvedQuality[] = [...main]
		.filter(([, candidate]) => !isPlaylist(candidate.url))
		.map(([id, candidate]) => {
			const ad = described.get(id)?.url;
			return {
				id,
				kind: 'file',
				height: null,
				sizeBytes: null,
				stream: {
					kind: 'file',
					urls: { main: candidate.url, ad: ad && !isPlaylist(ad) ? ad : undefined },
					extension: fileExtension(candidate.url)
				}
			};
		});

	const captions = ptmd.captions?.find((entry) => entry.format === 'webvtt' && entry.uri);
	return resolvedStreams([...adaptive, ...files], httpsOnly(captions?.uri), durationSeconds);
}

export async function resolveStreams(
	client: ZdfClient,
	document: RawDocument
): Promise<ResolvedStreams> {
	const ptmd = await client.getJson<RawPtmd>(ptmdUrl(document));
	const urls = listQualityUrls(ptmd, 'main');
	const masterUrl =
		urls.get('auto')?.url ?? [...urls.values()].find((entry) => isPlaylist(entry.url))?.url;

	// Like the reference tool: without the playlist, the direct files still work
	let master: HlsMaster | null = null;
	if (masterUrl && isPlaylist(masterUrl)) master = await loadMaster(client, masterUrl);
	return buildStreams(ptmd, master);
}
