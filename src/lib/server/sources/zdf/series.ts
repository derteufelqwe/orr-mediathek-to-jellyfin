/**
 * Episode discovery. The brand document lists only some of a show's videos, so the seasons
 * come from the API behind the website. If that fails, missing seasons are read from the
 * season pages the way the reference tool does it.
 */
import { groupSeasons } from '../../../shared/seasons.ts';
import type { MediaItem, SeriesDetail } from '../../../shared/types.ts';
import { AppError } from '../../errors.ts';
import { mapLimited } from '../../map-limited.ts';
import { onSite, uniqueById, withSeries } from '../items.ts';
import { SITE_ORIGIN, type ZdfClient } from './client.ts';
import { loadSeasons, mapGraphqlEpisode, type GqlSeason } from './graphql.ts';
import { episodeInfo, isMovieBrandId, mapItem } from './mappers.ts';
import {
	BRAND,
	RESULTS,
	SHARING_URL,
	TARGET,
	type RawDocument,
	type RawModule
} from './raw-types.ts';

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

function listedEpisodes(document: RawDocument, seriesIds: string[]): RawDocument[] {
	const targets = (document.module ?? []).flatMap(teaserTargets);
	return uniqueById(
		targets.filter(
			(target) => target.contentType === 'episode' && target.id && belongsTo(target, seriesIds)
		)
	);
}

/** Null where the page has no seasons or they cannot be read. */
async function loadNumberedSeasons(
	client: ZdfClient,
	canonical: string
): Promise<GqlSeason[] | null> {
	// A film's page has no seasons, only its video
	if (isMovieBrandId(canonical)) return null;
	return loadSeasons(client, canonical).catch((error: unknown) => {
		console.warn(`ZDF seasons of ${canonical} could not be read:`, error);
		return null;
	});
}

export async function buildSeries(
	client: ZdfClient,
	requestedId: string,
	document: RawDocument
): Promise<SeriesDetail> {
	const mapped = mapItem({ ...document, contentType: 'brand' });
	if (!mapped) throw new AppError('Diese Seite lässt sich nicht lesen.', 502);

	// The listed episodes are still useful if the page cannot be read
	const pageUrl = onSite(document[SHARING_URL], SITE_ORIGIN);
	const page = pageUrl ? await client.getText(pageUrl).catch(() => '') : '';
	// Series documents have no text of their own, but their page does
	const series = { ...mapped, description: mapped.description || pageDescription(page) };

	// The site's own ids, which is what its documents refer to
	const canonical = document.id ?? requestedId;
	const ids = [...new Set([canonical, requestedId])];
	const listed = listedEpisodes(document, ids);
	const seasons = await loadNumberedSeasons(client, canonical);
	const scraped =
		!seasons && pageUrl?.startsWith(`${SITE_ORIGIN}/serien/`)
			? await scrapeMissing(client, pageUrl, page, listed, ids)
			: [];

	const documents = [...listed, ...scraped].flatMap((raw) => {
		const item = mapItem(raw);
		return item ? [withSeries({ ...item, type: 'episode' }, series)] : [];
	});
	const episodes = seasons ? merge(documents, seasons, series) : documents;

	return { series, seasons: groupSeasons(episodes) };
}

/**
 * The numbered episodes, then the listed videos that are not among them. Where both know a
 * title, the document says more about it and the season list has the numbers.
 */
function merge(listed: MediaItem[], seasons: GqlSeason[], series: MediaItem): MediaItem[] {
	const byId = new Map(listed.map((item) => [item.id, item]));
	const byPage = new Map(listed.flatMap((item) => (item.pageUrl ? [[item.pageUrl, item]] : [])));
	const episodes = new Map<string, MediaItem>();
	const matched = new Set<MediaItem>();

	for (const season of seasons) {
		for (const node of season.episodes) {
			const numbered = mapGraphqlEpisode(node, season.number, series);
			if (!numbered) continue;
			const known = byId.get(numbered.id) ?? byPage.get(numbered.pageUrl ?? '');
			if (known) matched.add(known);
			const item = known
				? { ...known, season: numbered.season, episode: numbered.episode }
				: numbered;
			episodes.set(item.id, item);
		}
	}
	return [...episodes.values(), ...listed.filter((item) => !matched.has(item))];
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
