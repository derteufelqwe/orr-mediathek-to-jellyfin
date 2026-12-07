/**
 * ARTE offers one adaptive stream per title, with every language and accessibility
 * version as a rendition of its own. There are no direct files.
 */
import { AppError } from '../../errors.ts';
import {
	isGerman,
	parseMasterPlaylist,
	pickAudio,
	playlistUris,
	resolveHttps,
	type HlsMaster,
	type HlsSubtitle
} from '../../hls.ts';
import { httpsOnly } from '../items.ts';
import type { ResolvedStreams } from '../source.ts';
import { hlsQuality, resolvedStreams } from '../streams.ts';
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
	const main = pickAudio(master, 'main');
	const described = pickAudio(master, 'ad');
	const language =
		main && !isGerman(main.language) ? (LANGUAGES[main.language] ?? 'und') : undefined;

	const qualities = master.variants.map((variant) =>
		hlsQuality(variant, durationSeconds, {
			main: { video: variant.url, audio: main?.url, language },
			ad:
				described && isGerman(described.language)
					? { video: variant.url, audio: described.url }
					: undefined
		})
	);
	return resolvedStreams(qualities, captionsUrl, durationSeconds);
}

/** A subtitle rendition is a playlist around a single WebVTT file. */
async function subtitleFile(client: ArteClient, url: string): Promise<string | null> {
	const [file, ...others] = playlistUris(await client.getText(url));
	return file && !others.length ? resolveHttps(file, url) : null;
}

export async function resolveStreams(client: ArteClient, id: string): Promise<ResolvedStreams> {
	const config = await client.getJson<RawPlayerConfig>(`/api/player/v2/config/de/${id}`);
	const attributes = config.data?.attributes;
	if (attributes?.restriction?.geoblocking?.restrictedArea) {
		throw new AppError('Dieser Titel ist in Ihrem Land nicht abrufbar.', 400);
	}
	const url = httpsOnly(attributes?.streams?.find((entry) => entry.protocol?.includes('HLS'))?.url);
	if (!url) {
		const reason = attributes?.error;
		if (reason?.code?.startsWith('ERROR_AGE') && reason.message) {
			throw new AppError(`Wegen Jugendschutz: ${reason.message}`, 400);
		}
		throw new AppError('Zu diesem Titel gibt es (noch) kein Video.', 404);
	}

	const master = parseMasterPlaylist(await client.getText(url), url);
	const main = pickAudio(master, 'main');
	const subtitles = pickSubtitles(master, Boolean(main && !isGerman(main.language)));
	// Without subtitles the video can still be downloaded
	const captions = subtitles ? await subtitleFile(client, subtitles.url).catch(() => null) : null;

	return buildStreams(master, attributes?.metadata?.duration?.seconds ?? null, captions);
}
