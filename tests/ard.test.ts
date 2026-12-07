import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { parseMasterPlaylist } from '../src/lib/server/hls.ts';
import { ArdClient } from '../src/lib/server/sources/ard/client.ts';
import { ArdSource } from '../src/lib/server/sources/ard/index.ts';
import {
	dropVariants,
	mapItemPage,
	mapTeaser,
	parseTitle,
	showId
} from '../src/lib/server/sources/ard/mappers.ts';
import type { RawItemPage, RawTeaser } from '../src/lib/server/sources/ard/raw-types.ts';
import { search, searchPath } from '../src/lib/server/sources/ard/search.ts';
import { buildStreams } from '../src/lib/server/sources/ard/streams.ts';
import type { SearchTerms } from '../src/lib/shared/types.ts';
import { item } from './helpers.ts';

const fixture = (name: string) => readFile(new URL(`fixtures/${name}`, import.meta.url), 'utf8');
const itemPage = async () => JSON.parse(await fixture('ard-item.json')) as RawItemPage;

/** A fake ARD API that answers by path, with or without the query. */
function fakeArd(routes: Record<string, unknown>) {
	const requests: string[] = [];
	const fetchImpl: typeof fetch = async (input) => {
		const url = new URL(String(input));
		requests.push(url.pathname + url.search);
		const body = routes[url.pathname + url.search] ?? routes[url.pathname];
		if (body === undefined) return new Response('', { status: 404 });
		return new Response(JSON.stringify(body));
	};
	return { client: new ArdClient(fetchImpl), requests };
}

const SHOW = { id: 'crid://daserste.de/serie', title: 'Serie', coreAssetType: 'SEASON_SERIES' };
const SHOW_ID = Buffer.from(SHOW.id).toString('base64url');

const teaser = (id: string, title: string, overrides: Partial<RawTeaser> = {}): RawTeaser => ({
	id,
	type: 'ondemand',
	coreAssetType: 'EPISODE',
	longTitle: title,
	duration: 60,
	broadcastedOn: '2026-01-01T20:00:00Z',
	binaryFeatures: ['UT'],
	maturityContentRating: 'FSK12',
	publicationService: { name: 'BR', partner: 'br' },
	show: SHOW,
	...overrides
});

describe('ARD titles', () => {
	it('reads the numbers out of the title', () => {
		expect(parseTitle('Folge 8 · Staffel 5 | Babylon Berlin  (S05/E08)', 'Babylon Berlin')).toEqual(
			{
				title: 'Folge 8',
				season: 5,
				episode: 8
			}
		);
		expect(parseTitle('Folge 3 · Staffel 1 | Der Anfang (S01/E03)', 'Serie').title).toBe(
			'Der Anfang'
		);
		expect(parseTitle('Lasst Blumen sprechen (S05/E03) (Audiodeskription)', null)).toEqual({
			title: 'Lasst Blumen sprechen (Audiodeskription)',
			season: 5,
			episode: 3
		});
		expect(parseTitle('Hänsel und Gretel (45)', null)).toMatchObject({
			title: 'Hänsel und Gretel (45)',
			season: null
		});
	});

	it('drops other versions only where the plain video is listed too', () => {
		const items = [
			item({ id: 'ard:1', title: 'A' }),
			item({ id: 'ard:2', title: 'A (Audiodeskription)' }),
			item({ id: 'ard:3', title: 'A (mit Gebärdensprache)' }),
			item({ id: 'ard:4', title: 'B (mit Gebärdensprache)', episode: 9 })
		];
		expect(dropVariants(items).map((entry) => entry.id)).toEqual(['ard:1', 'ard:4']);
	});
});

describe('ARD mapping', () => {
	it('encodes the show id that lists only give as an address', () => {
		expect(showId(SHOW)).toBe(SHOW_ID);
		expect(showId({ ...SHOW, self: { id: 'abcdefgh' } })).toBe('abcdefgh');
		expect(showId(null)).toBeNull();
	});

	it('tells episodes, films and extras apart', () => {
		expect(mapTeaser(teaser('abcdefgh', 'Titel (S02/E04)'))).toMatchObject({
			id: 'ard:abcdefgh',
			source: 'ard',
			type: 'episode',
			title: 'Titel',
			season: 2,
			episode: 4,
			seriesId: `ard:${SHOW_ID}`,
			channel: 'BR',
			fsk: 12,
			hasSubtitles: true,
			hasAudioDescription: false
		});
		const single = { ...SHOW, coreAssetType: 'SINGLE' };
		expect(mapTeaser(teaser('abcdefgh', 'Film', { show: single }))).toMatchObject({
			type: 'film',
			seriesId: null
		});
		expect(mapTeaser(teaser('abcdefgh', 'x', { coreAssetType: 'EXTRA_TRAILER' }))?.type).toBe(
			'clip'
		);
		expect(mapTeaser(teaser('abcdefgh', 'Live', { type: 'live' }))).toBeNull();
	});

	it('reads a real item page', async () => {
		expect(mapItemPage(await itemPage(), 'abcdefgh')).toMatchObject({
			type: 'episode',
			title: 'Folge 1',
			seriesTitle: 'Babylon Berlin',
			season: 1,
			episode: 1,
			year: 2017,
			fsk: 12,
			durationSeconds: 2695,
			pageUrl: 'https://www.ardmediathek.de/video/abcdefgh',
			hasAudioDescription: true
		});
	});
});

describe('ARD streams', () => {
	it('offers the playlist resolutions first, then the files', async () => {
		const collection = (await itemPage()).widgets![0]!.mediaCollection!.embedded!;
		const master = parseMasterPlaylist(
			await fixture('ard-master.m3u8'),
			'https://cdn.test/master.m3u8'
		);
		const streams = buildStreams(collection, { main: master, ad: master });

		expect(streams.qualities.map((quality) => quality.id)).toEqual([
			'1080p50',
			'720p50',
			'540p50',
			'360p50',
			'270p50',
			'mp4-1080p',
			'mp4-720p',
			'mp4-540p',
			'mp4-360p'
		]);
		expect(streams.audioTracks).toEqual(['main', 'ad']);
		expect(streams.captionsUrl).toMatch(/\.vtt$/);
		const file = streams.qualities.find((quality) => quality.id === 'mp4-1080p')?.stream;
		expect(file).toMatchObject({
			urls: {
				main: expect.stringContaining('sendeton_1920x1080'),
				ad: expect.stringContaining('audiodeskription_1920x1080')
			}
		});
	});

	it('fetches the audio too where a playlist lists it separately', () => {
		const master = parseMasterPlaylist(
			`#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="VA",DEFAULT=YES,URI="audio.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=1000,RESOLUTION=640x360,AUDIO="a"
video.m3u8`,
			'https://cdn.test/master.m3u8'
		);
		expect(buildStreams({}, { main: master }).qualities[0]?.stream).toEqual({
			kind: 'hls',
			tracks: {
				main: { video: 'https://cdn.test/video.m3u8', audio: 'https://cdn.test/audio.m3u8' }
			}
		});
	});
});

describe('ARD search', () => {
	const terms: SearchTerms = {
		q: 'serie',
		type: 'all',
		audioDescription: false,
		subtitles: false,
		sort: 'relevance'
	};
	const list = (teasers: RawTeaser[], totalElements = teasers.length) => ({
		teasers,
		pagination: { totalElements }
	});
	const show = (id: string, title: string, overrides: Partial<RawTeaser> = {}) =>
		teaser(id, title, { type: 'show', coreAssetType: 'SEASON_SERIES', ...overrides });

	it('passes the filters to the ARD', () => {
		const path = searchPath('vods', { ...terms, audioDescription: true, sort: 'date' }, 2);
		expect(path).toContain('/search/vods/ard?query=serie&pageNumber=2&pageSize=24');
		expect(path).toContain('sortingCriteria=DATE_DESC&audioDes=true');
	});

	it('leaves out ZDF titles, film pages and livestreams', async () => {
		const { client } = fakeArd({
			[searchPath('shows', terms, 0)]: list(
				[
					show('showone1', 'Serie'),
					show('showtwo2', 'Anderes'),
					show('filmpage', 'Serie als Film', { coreAssetType: 'SINGLE' }),
					show('livenow1', 'Serie live', { type: 'live' }),
					show('fromzdf1', 'Serie', { publicationService: { partner: 'zdf' } })
				],
				20
			),
			[searchPath('vods', terms, 0)]: list([teaser('episode1', 'Folge (S01/E01)')])
		});
		const result = await search(client, terms, 0);
		expect(result.items.map((entry) => entry.id)).toEqual([
			'ard:showone1',
			'ard:episode1',
			'ard:showtwo2'
		]);
		expect(result).toMatchObject({ total: 21, nextPage: 1 });
	});
});

describe('ARD brands', () => {
	it('finds the show behind an editorial page through its videos', async () => {
		const terms: SearchTerms = {
			q: 'serie',
			type: 'series',
			audioDescription: false,
			subtitles: false,
			sort: 'relevance'
		};
		const { client } = fakeArd({
			[searchPath('shows', terms, 0)]: {
				teasers: [{ id: 'page', type: 'editorialPage', longTitle: 'Serie' }]
			},
			[searchPath('vods', terms, 0)]: { teasers: [teaser('episode1', 'A')] }
		});
		const result = await search(client, terms, 0);
		expect(result.items).toMatchObject([{ id: `ard:${SHOW_ID}`, type: 'series', title: 'Serie' }]);
	});
});

describe('ARD series', () => {
	it('reads the seasons one by one', async () => {
		const show = { ...SHOW, availableSeasons: ['1', '2'] };
		const asset = `/page-gateway/widgets/ard/asset/${SHOW_ID}?pageNumber=0&pageSize=100`;
		const list = (...teasers: RawTeaser[]) => ({
			teasers,
			pagination: { totalElements: teasers.length }
		});
		const { client } = fakeArd({
			[`/page-gateway/pages/ard/grouping/${SHOW_ID}`]: {
				title: 'Serie',
				synopsis: 'Über die Serie'
			},
			[asset]: list(teaser('episode1', 'A', { show })),
			[`${asset}&seasoned=true&seasonNumber=1`]: list(
				teaser('episode1', 'Folge 1: A', { show }),
				teaser('trailer1', 'Trailer', { show, coreAssetType: 'EXTRA_TRAILER' })
			),
			[`${asset}&seasoned=true&seasonNumber=2`]: list(teaser('episode2', 'B (S02/E01)', { show })),
			'/page-gateway/pages/ard/item/episode2': { widgets: [{ synopsis: 'Inhalt' }] }
		});

		const detail = await new ArdSource(client).detail(SHOW_ID);

		expect(detail.kind).toBe('series');
		if (detail.kind !== 'series') return;
		expect(detail.series).toMatchObject({ title: 'Serie', description: 'Über die Serie' });
		expect(
			detail.seasons.map((season) => [
				season.number,
				season.episodes.map((entry) => [entry.id, entry.episode, entry.description])
			])
		).toEqual([
			[1, [['ard:episode1', 1, '']]],
			[2, [['ard:episode2', 1, 'Inhalt']]]
		]);
	});
});
