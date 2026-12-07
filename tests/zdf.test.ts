/** Includes the cases of the reference tool's `tests/test_zdf.py` that apply here. */
import { readFile } from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
import { ZdfClient } from '../src/lib/server/sources/zdf/client.ts';
import { mapGraphqlEpisode, type RawGqlEpisode } from '../src/lib/server/sources/zdf/graphql.ts';
import { ZdfSource } from '../src/lib/server/sources/zdf/index.ts';
import { parseMasterPlaylist, parseMediaPlaylist } from '../src/lib/server/hls.ts';
import { episodeInfo, mapItem } from '../src/lib/server/sources/zdf/mappers.ts';
import {
	BRAND,
	PTMD_TEMPLATE,
	RESULTS,
	SEASON,
	SHARING_URL,
	TARGET,
	type RawDocument,
	type RawPtmd
} from '../src/lib/server/sources/zdf/raw-types.ts';
import { search, searchPath } from '../src/lib/server/sources/zdf/search.ts';
import {
	buildSeries,
	findSeasonNumbers,
	findVideoUrls,
	pageDescription
} from '../src/lib/server/sources/zdf/series.ts';
import { buildStreams, listQualityUrls, ptmdUrl } from '../src/lib/server/sources/zdf/streams.ts';
import { extractApiToken } from '../src/lib/server/sources/zdf/token.ts';
import type { SearchTerms, SeriesDetail } from '../src/lib/shared/types.ts';

const fixture = (name: string) => readFile(new URL(`fixtures/${name}`, import.meta.url), 'utf8');

const HOME = String.raw`{\"videoToken\":{\"apiToken\":\"token-1\"}}`;

type GraphqlHandler = (query: string, variables: Record<string, unknown>) => unknown;

/** A fake ZDF: answers by URL path and records the requests. */
function fakeZdf(routes: Record<string, unknown>, graphql?: GraphqlHandler) {
	const requests: { url: URL; headers: Headers }[] = [];
	const fetchImpl: typeof fetch = async (input, init) => {
		const url = new URL(String(input));
		requests.push({ url, headers: new Headers(init?.headers) });
		if (url.href === 'https://www.zdf.de/') return new Response(HOME);
		if (url.pathname === '/graphql' && graphql) {
			const sent = JSON.parse(String(init?.body));
			return new Response(JSON.stringify(graphql(sent.query, sent.variables)));
		}
		const body = routes[url.pathname + url.search] ?? routes[url.pathname];
		if (body === undefined) return new Response('', { status: 404 });
		return new Response(typeof body === 'string' ? body : JSON.stringify(body));
	};
	return { client: new ZdfClient(fetchImpl), requests };
}

describe('API token', () => {
	it('reads the escaped token of the current pages', () => {
		const html = String.raw`{\"videoToken\":{\"apiToken\":\"test-token-123\",\"expiresAt\":\"2030-01-01T00:00:00Z\"}}`;
		expect(extractApiToken(html)).toEqual({
			value: 'test-token-123',
			expiresAt: Date.parse('2030-01-01T00:00:00Z')
		});
	});

	it('reads plain JSON and legacy pages', () => {
		expect(extractApiToken('{"videoToken":{"apiToken":"abc"}}')?.value).toBe('abc');
		expect(extractApiToken('window.zdfsite.player.apiToken = "old"')?.value).toBe('old');
		expect(extractApiToken('<html></html>')).toBeNull();
	});
});

describe('client', () => {
	it('follows content redirects and sends the token to the API only', async () => {
		const { client, requests } = fakeZdf({
			'/content/documents/example-100.json': {
				profile: 'http://zdf.de/rels/moved-permanently',
				location: '/content/documents/zdf/new/example-100.json'
			},
			'/content/documents/zdf/new/example-100.json': { title: 'Example' }
		});
		await expect(client.getDocument('example-100')).resolves.toEqual({ title: 'Example' });
		for (const { url, headers } of requests) {
			expect(headers.has('Api-Auth')).toBe(url.host === 'api.zdf.de');
		}
		await expect(client.getJson('https://evil.example/x')).rejects.toThrow('Unerwartete');
	});

	it('fetches a new token once if it is rejected', async () => {
		let apiCalls = 0;
		const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
			if (String(input) === 'https://www.zdf.de/') return new Response(HOME);
			expect(new Headers(init?.headers).get('Api-Auth')).toBe('Bearer token-1');
			return ++apiCalls === 1 ? new Response('', { status: 401 }) : new Response('{"ok":1}');
		});
		await expect(new ZdfClient(fetchImpl).getJson('/api-path')).resolves.toEqual({ ok: 1 });
		expect(fetchImpl).toHaveBeenCalledTimes(4);
	});
});

describe('streams', () => {
	it('builds the PTMD address from the template or the external id', () => {
		const template = '/tmd/2/{playerId}/vod/ptmd/mediathek/example/4';
		const document: RawDocument = {
			mainVideoContent: { [TARGET]: { streams: { default: { [PTMD_TEMPLATE]: template } } } }
		};
		expect(ptmdUrl(document)).toBe(
			'https://api.zdf.de/tmd/2/ngplayer_2_4/vod/ptmd/mediathek/example/4'
		);
		expect(ptmdUrl({ mainVideoContent: { [TARGET]: { extId: 'abc' } } })).toMatch(
			'/ptmd/mediathek/abc'
		);
		expect(() => ptmdUrl({})).toThrow('kein abspielbares Video');
	});

	it('prefers the progressive MP4 of the main track', () => {
		const format = (mimeType: string, isAdaptive: boolean, uri: string) => ({
			mimeType,
			isAdaptive,
			qualities: [{ quality: 'high', audio: { tracks: [{ class: 'main', uri }] } }]
		});
		const ptmd: RawPtmd = {
			priorityList: [
				{
					formitaeten: [
						format('video/webm', false, 'https://example/high.webm'),
						format('application/x-mpegURL', true, 'https://example/master.m3u8'),
						format('video/mp4', false, 'https://example/high.mp4')
					]
				}
			]
		};
		expect(listQualityUrls(ptmd, 'main').get('high')?.url).toBe('https://example/high.mp4');
		expect(listQualityUrls(ptmd, 'ad').size).toBe(0);
	});

	it('names playlist variants by resolution and frame rate', () => {
		const master = parseMasterPlaylist(
			`#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=3429496,RESOLUTION=1280x720,FRAME-RATE=50.000
720.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=6990968,RESOLUTION=1920x1080,FRAME-RATE=50.000
1080.m3u8
`,
			'https://example/master.m3u8'
		);
		expect(master.variants.map((variant) => [variant.label, variant.url])).toEqual([
			['1080p50', 'https://example/1080.m3u8'],
			['720p50', 'https://example/720.m3u8']
		]);
	});

	it('reads a real ZDF stream with audio description', async () => {
		const master = parseMasterPlaylist(
			await fixture('master.m3u8'),
			'https://zdfvod.akamaized.net/master.m3u8'
		);
		const streams = buildStreams(JSON.parse(await fixture('ptmd.json')) as RawPtmd, master);

		expect(streams.audioTracks).toEqual(['main', 'ad']);
		expect(streams.captionsUrl).toMatch(/\.vtt$/);
		expect(streams.durationSeconds).toBeGreaterThan(60);
		const best = streams.qualities[0];
		expect(best?.id).toBe('1080p50');
		expect(best?.sizeBytes).toBeGreaterThan(100e6);
		expect(best?.stream.kind).toBe('hls');
		if (best?.stream.kind === 'hls') {
			expect(best.stream.tracks.main?.audio).not.toBe(best.stream.tracks.ad?.audio);
		}
		expect(streams.qualities.some((entry) => entry.kind === 'file')).toBe(true);
		// Every label appears once, although the playlist repeats resolutions
		const ids = streams.qualities.map((entry) => entry.id);
		expect(new Set(ids).size).toBe(ids.length);
	});
});

const episodeDocument = (id: string, season: number, episode: number): RawDocument => ({
	id,
	contentType: 'episode',
	title: id,
	[SHARING_URL]: `https://www.zdf.de/video/serien/serie-100/${id}`,
	[BRAND]: { [TARGET]: { id: 'serie-100', title: 'Serie' } },
	programmeItem: [{ [TARGET]: { episodeNumber: episode, [SEASON]: { seasonNumber: season } } }],
	mainVideoContent: { [TARGET]: { duration: 60, attrs: ['UT'] } }
});

describe('media playlist', () => {
	const base = 'https://cdn.test/a/index.m3u8';
	const playlist = (...lines: string[]) => ['#EXTM3U', ...lines].join('\r\n');
	const segment = '#EXTINF:8.000,\r\nseg-1.ts';

	it('lists the segments with their length', () => {
		const media = parseMediaPlaylist(
			playlist(
				'#EXT-X-KEY:METHOD=NONE',
				segment,
				'#EXTINF:3.5,',
				'https://other.test/2.ts',
				'#EXT-X-ENDLIST'
			),
			base
		);
		expect(media?.segments).toEqual([
			{ url: 'https://cdn.test/a/seg-1.ts', duration: 8 },
			{ url: 'https://other.test/2.ts', duration: 3.5 }
		]);
	});

	it.each([
		['unfinished', [segment]],
		['encrypted', ['#EXT-X-KEY:METHOD=AES-128,URI="k"', segment, '#EXT-X-ENDLIST']],
		['byte ranges', ['#EXT-X-BYTERANGE:100@0', segment, '#EXT-X-ENDLIST']],
		['fragmented MP4', ['#EXT-X-MAP:URI="init.mp4"', segment, '#EXT-X-ENDLIST']],
		['not https', ['#EXTINF:8,', 'http://cdn.test/1.ts', '#EXT-X-ENDLIST']],
		['a local file', ['#EXTINF:8,', 'file:///etc/passwd', '#EXT-X-ENDLIST']],
		['empty', ['#EXT-X-ENDLIST']]
	])('does not split a playlist that is %s', (_, lines) => {
		expect(parseMediaPlaylist(playlist(...lines), base)).toBeNull();
	});
});

describe('mapping', () => {
	it('reads season and episode from the programme metadata', () => {
		expect(episodeInfo(episodeDocument('x', 1, 4))).toEqual({ season: 1, episode: 4 });
		expect(episodeInfo({})).toBeNull();
	});

	it('recognises films and drops documents without video', () => {
		const film = {
			...episodeDocument('film-100', 1, 1),
			[SHARING_URL]: 'https://www.zdf.de/video/filme/x/film-100'
		};
		expect(mapItem(film)?.type).toBe('film');
		expect(mapItem({ id: 'news-1', contentType: 'news' })).toBeNull();
		expect(mapItem({ id: 'page-1', contentType: 'category' })).toBeNull();
	});
});

describe('search', () => {
	const query: SearchTerms = {
		q: 'bond',
		type: 'all',
		audioDescription: false,
		subtitles: false,
		sort: 'relevance'
	};

	it('passes the filters to ZDF', () => {
		const path = searchPath({ ...query, type: 'series', audioDescription: true, sort: 'date' }, 1);
		expect(path).toContain('contentTypes=brand&attrs=AD&sortBy=date&sortOrder=desc');
	});

	const landingPage = { [TARGET]: { id: 'skyfall-movie-100', contentType: 'brand' } };

	it('hides the landing pages of films and reads on until there are results', async () => {
		const { client } = fakeZdf({
			[searchPath(query, 1)]: { totalResultsCount: 30, next: 'x', [RESULTS]: [landingPage] },
			[searchPath(query, 2)]: {
				totalResultsCount: 30,
				[RESULTS]: [{ [TARGET]: episodeDocument('folge-1', 1, 1) }]
			}
		});
		const result = await search(client, query, 1);
		expect(result.items.map((entry) => entry.id)).toEqual(['zdf:folge-1']);
		expect(result.nextPage).toBeNull();
	});

	it('leaves ARD titles to the ARD source', async () => {
		const { client } = fakeZdf({
			'/search/documents': {
				[RESULTS]: [{ [TARGET]: episodeDocument('page-video-ard-tatort-100', 1, 1) }]
			}
		});
		await expect(search(client, query, 1)).resolves.toMatchObject({ items: [] });
	});

	it('stops reading after a few pages', async () => {
		const { client, requests } = fakeZdf({
			'/search/documents': { totalResultsCount: 500, next: 'x', [RESULTS]: [landingPage] }
		});
		await expect(search(client, query, 1)).resolves.toMatchObject({ items: [], nextPage: 5 });
		expect(requests.filter(({ url }) => url.pathname === '/search/documents')).toHaveLength(4);
	});
});

describe('series', () => {
	it('finds the season tabs', () => {
		expect(findSeasonNumbers('Staffel 4 Staffel 1 Staffel 3 Staffel 2')).toEqual([1, 2, 3, 4]);
	});

	it('reads the description from the series page', () => {
		const html =
			'<meta name="description" content="&quot;Fragen&quot; &amp; Forschen &#x27;x&#39;">';
		expect(pageDescription(html)).toBe('"Fragen" & Forschen \'x\'');
		expect(pageDescription('<html></html>')).toBe('');
	});

	it('only takes video links of its own collection', () => {
		const episode = 'https://www.zdf.de/video/serien/example-100/episode-1-100';
		const html = `${episode}\\" ${episode}\\" https://www.zdf.de/video/serien/other-100/trailer\\"`;
		expect(findVideoUrls('https://www.zdf.de/serien/example-100', html)).toEqual([episode]);
	});

	it('reads seasons the series document leaves out from the season pages', async () => {
		const page = 'https://www.zdf.de/serien/serie-100';
		const document: RawDocument = {
			id: 'serie-100',
			title: 'Serie',
			[SHARING_URL]: page,
			module: [
				{ filterRef: { results: { [RESULTS]: [{ [TARGET]: episodeDocument('a', 1, 1) }] } } },
				{
					teaser: [
						{ [TARGET]: episodeDocument('b', 1, 2) },
						// An advertisement for another show
						{ [TARGET]: { ...episodeDocument('c', 1, 1), [BRAND]: {}, [SHARING_URL]: '' } }
					]
				}
			]
		};
		const { client } = fakeZdf({
			'/serien/serie-100': 'Staffel 1 Staffel 2',
			'/serien/serie-100?staffel=2': '"https://www.zdf.de/video/serien/serie-100/d"',
			'/content/documents/d.json': episodeDocument('d', 2, 1)
		});

		const detail = await buildSeries(client, 'serie-100', document);

		expect(
			detail?.seasons.map((season) => [season.number, season.episodes.map((e) => e.id)])
		).toEqual([
			[1, ['zdf:a', 'zdf:b']],
			[2, ['zdf:d']]
		]);
		expect(detail?.series.id).toBe('zdf:serie-100');
		expect(detail?.seasons[0]?.episodes[0]?.seriesId).toBe('zdf:serie-100');
	});
});

const node = (id: string, episode: number, extra: RawGqlEpisode = {}): RawGqlEpisode => ({
	canonical: id,
	sharingUrl: `https://www.zdf.de/video/shows/show-100/${id}`,
	title: id,
	episodeInfo: { episodeNumber: episode },
	currentMedia: { nodes: [{ duration: 1800, vodMediaType: 'DEFAULT' }] },
	...extra
});

const season = (number: number, nodes: RawGqlEpisode[], endCursor?: string) => ({
	number,
	episodes: { pageInfo: { hasNextPage: Boolean(endCursor), endCursor }, nodes }
});

const collection = (...nodes: unknown[]) => ({
	data: { smartCollectionByCanonical: { seasons: { nodes } } }
});

/** The ids of every season, in order */
const numbers = (detail: SeriesDetail | null) =>
	detail?.seasons.map((entry) => [entry.number, entry.episodes.map((e) => e.id)]);

describe('seasons from the website API', () => {
	const page = 'https://www.zdf.de/serien/show-100';
	const document: RawDocument = {
		id: 'show-100',
		title: 'Show',
		[SHARING_URL]: page,
		module: [
			{
				teaser: ['known', 'extra'].map((id) => ({
					[TARGET]: {
						id,
						contentType: 'episode',
						title: `${id} document`,
						tvService: 'ZDFneo',
						editorialDate: '2026-07-17',
						[BRAND]: { [TARGET]: { id: 'show-100' } },
						mainVideoContent: { [TARGET]: {} }
					}
				}))
			}
		]
	};

	it('maps an episode', () => {
		const series = { id: 'zdf:show-100', title: 'Show' };
		const item = mapGraphqlEpisode(
			node('folge-100', 7, {
				leadParagraph: 'Text',
				editorialDate: '2026-01-30T21:30:00Z',
				productionYear: 2026,
				contentOwner: { title: 'ZDF' },
				availability: { vod: { visibleTo: '2027-01-30T22:00:00Z', fsk: 'FSK 12' } },
				teaser: {
					title: 'Titel',
					imageWithoutLogo: {
						layouts: { dim768X432: 'https://img.test/s', dim1920X1080: 'http://img.test/l' }
					}
				},
				streamingOptions: { ad: true, ut: false },
				currentMedia: {
					nodes: [
						{ duration: 1, vodMediaType: 'DGS' },
						{ duration: 2217, vodMediaType: 'DEFAULT' }
					]
				}
			}),
			2026,
			series
		);
		expect(item).toMatchObject({
			id: 'zdf:folge-100',
			type: 'episode',
			title: 'Titel',
			description: 'Text',
			imageUrl: 'https://img.test/s',
			posterUrl: null,
			channel: 'ZDF',
			seriesId: 'zdf:show-100',
			season: 2026,
			episode: 7,
			durationSeconds: 2217,
			availableUntil: '2027-01-30T22:00:00Z',
			fsk: 12,
			year: 2026,
			hasAudioDescription: true,
			hasSubtitles: false
		});
		const unrated = node('a', 1, { availability: { vod: { fsk: 'none' } } });
		expect(mapGraphqlEpisode(unrated, 1, series)?.fsk).toBeNull();
		expect(mapGraphqlEpisode({ ...unrated, canonical: null }, 1, series)).toBeNull();
		expect(mapGraphqlEpisode({ ...unrated, currentMedia: null }, 1, series)).toBeNull();
	});

	it('numbers the episodes and keeps the other listed videos', async () => {
		const { client, requests } = fakeZdf({ '/serien/show-100': 'Staffel 1 Staffel 2' }, () =>
			collection(season(2026, [node('known', 1), node('new', 2)]), season(2025, [node('old', 38)]))
		);

		const detail = await buildSeries(client, 'show-100', document);

		expect(numbers(detail)).toEqual([
			[2025, ['zdf:old']],
			[2026, ['zdf:known', 'zdf:new']],
			[null, ['zdf:extra']]
		]);
		// The document knows more about a title than the season list does
		expect(detail?.seasons[1]?.episodes[0]).toMatchObject({
			title: 'known document',
			channel: 'ZDFneo',
			season: 2026,
			episode: 1
		});
		// No season pages are read on top
		expect(requests.filter(({ url }) => url.search.includes('staffel'))).toEqual([]);
		for (const { url, headers } of requests) {
			expect(headers.has('Api-Auth')).toBe(url.host === 'api.zdf.de');
		}
	});

	it('reads a long season page by page', async () => {
		const asked: Record<string, unknown>[] = [];
		const { client } = fakeZdf({}, (_, variables) => {
			asked.push(variables);
			if (!variables.after) {
				return collection(season(2026, [node('a', 1)]), season(2025, [node('b', 1)], 'more'));
			}
			return collection(season(2025, [node('c', 2)]));
		});

		const detail = await buildSeries(client, 'show-100', { id: 'show-100', title: 'Show' });

		expect(numbers(detail)).toEqual([
			[2025, ['zdf:b', 'zdf:c']],
			[2026, ['zdf:a']]
		]);
		expect(asked[1]).toEqual({ canonical: 'show-100', index: 1, after: 'more' });
	});

	it.each([
		['knows no seasons', { data: { smartCollectionByCanonical: null } }],
		['rejects the query', { errors: [{ message: 'Cannot query field' }] }],
		['leaves a season out', collection({ number: 1, episodes: null })]
	])('falls back to the listed videos if the API %s', async (_, answer) => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const { client } = fakeZdf({}, () => answer);
		const detail = await buildSeries(client, 'show-100', document);
		expect(numbers(detail)).toEqual([[null, ['zdf:known', 'zdf:extra']]]);
		warn.mockRestore();
	});

	it('numbers a single episode', async () => {
		const routes = {
			'/content/documents/folge.json': {
				id: 'folge',
				contentType: 'episode',
				mainVideoContent: { [TARGET]: {} }
			}
		};
		const answered = fakeZdf(routes, () => ({
			data: { videoByCanonical: { episodeInfo: { seasonNumber: 2026, episodeNumber: 31 } } }
		}));
		await expect(new ZdfSource(answered.client).detail('folge')).resolves.toMatchObject({
			item: { season: 2026, episode: 31 }
		});

		const unavailable = fakeZdf(routes);
		await expect(new ZdfSource(unavailable.client).detail('folge')).resolves.toMatchObject({
			item: { season: null, episode: null }
		});
	});
});
