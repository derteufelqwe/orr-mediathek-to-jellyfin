/**
 * Episode discovery. The brand document lists most of a series' episodes in one request.
 * It can leave out whole seasons, so those are read from the season pages the way the
 * reference tool does it.
 */
import type { MediaItem, Season, SeriesDetail } from '../../shared/types.ts';
import { SITE_ORIGIN, type ZdfClient } from './client.ts';
import { episodeInfo, mapItem } from './mappers.ts';
import {
	BRAND,
	RESULTS,
	SHARING_URL,
	TARGET,
	type RawDocument,
	type RawModule
} from './raw-types.ts';

const CONCURRENCY = 8;
const MAX_SCRAPED_EPISODES = 400;

function teaserTargets(module: RawModule): RawDocument[] {
	const lists = [
		module.filterRef?.results?.[RESULTS],
		module.filterRef?.resultsWithVideo?.[RESULTS],
		module.teaser
	];
	return lists.flatMap((list) => (list ?? []).flatMap((teaser) => teaser[TARGET] ?? []));
}

/** Series pages also advertise other shows, so only episodes of this brand count. */
function belongsTo(episode: RawDocument, seriesIds: string[]): boolean {
	const brandId = episode[BRAND]?.[TARGET]?.id;
	const url = episode[SHARING_URL] ?? '';
	return seriesIds.some((id) => brandId === id || url.includes(`/${id}/`));
}

export function listedEpisodes(document: RawDocument, seriesIds: string[]): RawDocument[] {
	const byId = new Map<string, RawDocument>();
	for (const target of (document.module ?? []).flatMap(teaserTargets)) {
		if (target.contentType === 'episode' && target.id && belongsTo(target, seriesIds)) {
			byId.set(target.id, target);
		}
	}
	return [...byId.values()];
}

export function groupSeasons(episodes: MediaItem[]): Season[] {
	const groups = new Map<number | null, MediaItem[]>();
	for (const episode of episodes) {
		groups.set(episode.season, [...(groups.get(episode.season) ?? []), episode]);
	}
	const aired = (item: MediaItem) => item.airedAt ?? '';
	return [...groups.entries()]
		.sort(([a], [b]) => (a ?? Number.MAX_SAFE_INTEGER) - (b ?? Number.MAX_SAFE_INTEGER))
		.map(([number, list]) => ({
			number,
			episodes: list.sort((a, b) =>
				number === null
					? aired(b).localeCompare(aired(a))
					: (a.episode ?? 0) - (b.episode ?? 0) || aired(a).localeCompare(aired(b))
			)
		}));
}

export async function buildSeries(
	client: ZdfClient,
	requestedId: string,
	document: RawDocument
): Promise<SeriesDetail | null> {
	const mapped = mapItem({ ...document, contentType: 'brand' });
	if (!mapped) return null;

	// The listed episodes are still useful if the page cannot be read
	const pageUrl = document[SHARING_URL];
	const onSite = pageUrl?.startsWith(`${SITE_ORIGIN}/`);
	const page = pageUrl && onSite ? await client.getText(pageUrl).catch(() => '') : '';
	// Series documents have no text of their own, but their page does
	const series = { ...mapped, description: mapped.description || pageDescription(page) };

	const ids = [...new Set([series.id, requestedId])];
	const listed = listedEpisodes(document, ids);
	const scraped = pageUrl?.startsWith(`${SITE_ORIGIN}/serien/`)
		? await scrapeMissing(client, pageUrl, page, listed, ids)
		: [];
	const documents = [...listed, ...scraped];

	const episodes = documents.flatMap((raw) => {
		const item = mapItem(raw);
		if (!item) return [];
		return [{ ...item, type: 'episode' as const, seriesId: series.id, seriesTitle: series.title }];
	});

	return { series, seasons: groupSeasons(episodes) };
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function pageDescription(html: string): string {
	const content = /<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? '';
	return content
		.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (entity, name: string) => {
			if (!name.startsWith('#')) return ENTITIES[name] ?? entity;
			const hex = name[1]?.toLowerCase() === 'x';
			const code = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
			return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
		})
		.trim();
}

/** Port of `find_season_numbers`. */
export function findSeasonNumbers(html: string): number[] {
	const numbers = [...html.matchAll(/\bStaffel\s+(\d+)\b/g)].map((match) => Number(match[1]));
	return [...new Set(numbers)].sort((a, b) => a - b);
}

/** Port of `find_video_urls` for collection pages. */
export function findVideoUrls(pageUrl: string, html: string): string[] {
	const path = new URL(pageUrl).pathname.replace(/\/$/, '');
	const prefix = `/video${path}/`;
	const candidates = html.match(/https:\/\/www\.zdf\.de\/video\/[^\s"\\<>]+/g) ?? [];
	return [...new Set(candidates)].filter((url) => new URL(url).pathname.startsWith(prefix));
}

/** Episodes of seasons the series page offers but the brand document does not list. */
async function scrapeMissing(
	client: ZdfClient,
	pageUrl: string,
	firstPage: string,
	listed: RawDocument[],
	ids: string[]
): Promise<RawDocument[]> {
	const present = new Set(listed.map((episode) => episodeInfo(episode)?.season));
	const missing = findSeasonNumbers(firstPage).filter((season) => !present.has(season));
	const seasonPages = await mapLimited(missing, (season) =>
		client.getText(`${pageUrl}?staffel=${season}`).catch(() => '')
	);
	// Without anything listed, the first page counts too (single season shows)
	const pages = listed.length ? seasonPages : [firstPage, ...seasonPages];

	const known = new Set(listed.map((episode) => episode.id));
	const videoIds = pages
		.flatMap((html) => findVideoUrls(pageUrl, html))
		.map((url) => new URL(url).pathname.split('/').at(-1) ?? '')
		.filter((id) => id && !known.has(id));

	const documents = await mapLimited([...new Set(videoIds)].slice(0, MAX_SCRAPED_EPISODES), (id) =>
		client.getDocument(id).catch(() => null)
	);
	return documents.filter(
		(entry): entry is RawDocument =>
			entry !== null && entry.contentType === 'episode' && belongsTo(entry, ids)
	);
}

async function mapLimited<T, R>(values: T[], task: (value: T) => Promise<R>): Promise<R[]> {
	const results = new Array<R>(values.length);
	let next = 0;
	const worker = async () => {
		while (next < values.length) {
			const index = next++;
			results[index] = await task(values[index] as T);
		}
	};
	await Promise.all(Array.from({ length: Math.min(CONCURRENCY, values.length) }, worker));
	return results;
}
