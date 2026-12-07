/**
 * ARTE offers one adaptive stream per title, with every language and accessibility
 * version as a rendition of its own. There are no direct files.
 */
import { compareQuality } from '../../../shared/quality.ts';
import { AppError } from '../../errors.ts';
import {
	isGerman,
	parseMasterPlaylist,
	pickAudio,
	type HlsMaster,
	type HlsSubtitle
} from '../../hls.ts';
import { availableTracks, type ResolvedQuality, type ResolvedStreams } from '../source.ts';
import type { ArteClient } from './client.ts';
import type { RawPlayerConfig } from './raw-types.ts';

/** The playlist's two-letter codes as MP4 files write them */
const LANGUAGES: Record<string, string> = {
	en: 'eng',
	es: 'spa',
	fr: 'fra',
	it: 'ita',
	ka: 'kat',
	pl: 'pol',
	ro: 'ron'
};

const HARD_OF_HEARING = /Gehörlose|Schwerhörige|Hörgeschädigte/i;

/**
 * German subtitles for the whole film. Next to another language the translation is wanted
 * first, next to German the version that also describes sounds.
 */
export function pickSubtitles(master: HlsMaster, translated: boolean): HlsSubtitle | undefined {
	const full = master.subtitles.filter((entry) => isGerman(entry.language) && !entry.forced);
	return full.find((entry) => HARD_OF_HEARING.test(entry.name) !== translated) ?? full[0];
}

export function buildStreams(
	master: HlsMaster,
	durationSeconds: number | null,
	captionsUrl: string | null
): ResolvedStreams {
	const main = pickAudio(master, false);
	const described = pickAudio(master, true);
	const language =
		main && !isGerman(main.language) ? (LANGUAGES[main.language] ?? 'und') : undefined;

	const qualities: ResolvedQuality[] = master.variants
		.map((variant): ResolvedQuality => ({
			id: variant.label,
			kind: 'hls',
			height: variant.height,
			sizeBytes: durationSeconds
				? Math.round((variant.averageBandwidth / 8) * durationSeconds)
				: null,
			stream: {
				kind: 'hls',
				tracks: {
					main: { video: variant.url, audio: main?.url, language },
					ad:
						described && isGerman(described.language)
							? { video: variant.url, audio: described.url }
							: undefined
				}
			}
		}))
		.sort(compareQuality);

	return { qualities, audioTracks: availableTracks(qualities), captionsUrl, durationSeconds };
}

/** A subtitle rendition is a playlist around a single WebVTT file. */
async function subtitleFile(client: ArteClient, url: string): Promise<string | null> {
	const playlist = await client.getText(url);
	const files = playlist
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line && !line.startsWith('#'));
	if (files.length !== 1) return null;
	const file = new URL(files[0] as string, url);
	return file.protocol === 'https:' ? file.href : null;
}

export async function resolveStreams(client: ArteClient, id: string): Promise<ResolvedStreams> {
	const config = await client.getJson<RawPlayerConfig>(`/api/player/v2/config/de/${id}`);
	const attributes = config.data?.attributes;
	if (attributes?.restriction?.geoblocking?.restrictedArea) {
		throw new AppError('Dieser Titel ist in Ihrem Land nicht abrufbar.');
	}
	const url = attributes?.streams?.find((stream) => stream.protocol?.includes('HLS'))?.url;
	if (!url?.startsWith('https://')) {
		const reason = attributes?.error;
		if (reason?.code?.startsWith('ERROR_AGE') && reason.message) {
			throw new AppError(`Wegen Jugendschutz: ${reason.message}`);
		}
		throw new AppError('Zu diesem Titel gibt es (noch) kein Video.', 404);
	}

	const master = parseMasterPlaylist(await client.getText(url), url);
	const main = pickAudio(master, false);
	const subtitles = pickSubtitles(master, Boolean(main && !isGerman(main.language)));
	// Without subtitles the video can still be downloaded
	const captions = subtitles ? await subtitleFile(client, subtitles.url).catch(() => null) : null;

	return buildStreams(master, attributes?.metadata?.duration?.seconds ?? null, captions);
}
