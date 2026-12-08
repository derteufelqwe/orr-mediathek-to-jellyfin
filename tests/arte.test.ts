import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ffmpegArguments, type RemuxOptions } from '../src/lib/server/download/ffmpeg.ts';
import { createRunner } from '../src/lib/server/download/runner.ts';
import { stagedFile } from '../src/lib/server/pipeline/staging.ts';
import { downloadFiles, loadPlaylists } from '../src/lib/server/download/segments.ts';
import { segmentDirectory } from '../src/lib/server/download/work-files.ts';
import { parseMasterPlaylist, parseSingleFilePlaylist, pickAudio } from '../src/lib/server/hls.ts';
import { ArteClient } from '../src/lib/server/sources/arte/client.ts';
import { ArteSource } from '../src/lib/server/sources/arte/index.ts';
import { mapTeaser, seriesOf } from '../src/lib/server/sources/arte/mappers.ts';
import type { RawTeaser } from '../src/lib/server/sources/arte/raw-types.ts';
import { search, searchPath } from '../src/lib/server/sources/arte/search.ts';
import { buildSeries } from '../src/lib/server/sources/arte/series.ts';
import { buildStreams, pickSubtitles } from '../src/lib/server/sources/arte/streams.ts';
import { unsupported } from '../src/lib/shared/sources.ts';
import type { SearchTerms } from '../src/lib/shared/types.ts';
import { activeJob, newJob, processing, reportInto, temporaryDirectories } from './helpers.ts';

const temporaryDirectory = temporaryDirectories();

const show = (programId: string, extra: Partial<RawTeaser> = {}): RawTeaser => ({
	programId,
	kind: { code: 'SHOW' },
	title: programId,
	availability: { start: '2026-11-20T04:00:00Z', hasVideoStreams: true },
	...extra
});
const collection = (programId: string, code = 'TV_SERIES', title = 'Hungry'): RawTeaser => ({
	programId,
	kind: { code },
	title
});

/** An API that answers the paths given here */
function fakeArte(answers: Record<string, unknown>) {
	const asked: string[] = [];
	const client = new ArteClient((async (input: string | URL) => {
		const url = new URL(input);
		const key = url.pathname + url.search;
		asked.push(key);
		const answer = answers[key];
		if (answer === undefined) return new Response('', { status: 404 });
		return new Response(typeof answer === 'string' ? answer : JSON.stringify(answer));
	}) as typeof fetch);
	return { client, asked };
}

describe('ARTE entries', () => {
	it('tells films, episodes, clips and collections apart', () => {
		expect(mapTeaser(show('100000-000-A'))?.type).toBe('film');
		expect(mapTeaser(show('100000-002-A'))?.type).toBe('episode');
		expect(mapTeaser(show('100000-000-A', { kind: { code: 'BONUS' } }))?.type).toBe('clip');
		expect(mapTeaser(collection('RC-028081'))?.type).toBe('series');
		expect(mapTeaser(collection('RC-014034', 'MAGAZINE'))?.type).toBe('series');
		expect(mapTeaser(collection('RC-015792', 'TOPIC'))).toBeNull();
		expect(mapTeaser(show('100000-000-A', { kind: { code: 'TRAILER' } }))).toBeNull();
		expect(
			mapTeaser(show('100000-000-A', { availability: { hasVideoStreams: false } }))
		).toBeNull();
		expect(mapTeaser(show('../etc'))).toBeNull();
	});

	it('keeps the full title unless the series is known', () => {
		const teaser = show('127263-001-A', {
			title: 'Hungry - Staffel 2 (1/6)',
			subtitle: 'Welcome Back'
		});
		expect(mapTeaser(teaser)).toMatchObject({
			title: 'Hungry - Staffel 2 (1/6) - Welcome Back',
			seriesTitle: null
		});

		const series = seriesOf([
			{ programId: 'RC-028083', kind: 'TV_SERIES', catalogType: 'SEASON', title: 'Staffel 2' },
			{ programId: 'RC-028081', kind: 'TV_SERIES', catalogType: 'SERIES', title: 'Hungry' }
		]);
		expect(mapTeaser(teaser, { series })).toMatchObject({
			title: 'Welcome Back',
			seriesId: 'arte:RC-028081',
			seriesTitle: 'Hungry',
			season: 2,
			episode: 1
		});
		expect(mapTeaser({ ...teaser, subtitle: null }, { series })?.title).toBe('Folge 1');
	});

	it('counts a series without seasons as the first, but not a magazine', () => {
		const teaser = show('123892-002-A', { title: 'Babylon Prag (2/2)' });
		const series = { id: 'RC-028281', title: 'Babylon Prag', magazine: false };
		expect(mapTeaser(teaser, { series })).toMatchObject({ season: 1, episode: 2 });
		expect(mapTeaser(teaser, { series: { ...series, magazine: true } })?.season).toBeNull();
	});

	it('counts episodes within the season and drops markup', () => {
		const item = mapTeaser(
			show('129848-008-A', {
				title: 'Beforeigners - Staffel 2 (2/6)',
				episodeInfo: { episode: 8 },
				shortDescription: 'Eins.<br />Zwei <i>drei</i>.',
				fullDescription: 'Lang'
			})
		);
		expect(item).toMatchObject({ season: 2, episode: 2, description: 'Eins.\nZwei drei.' });
	});

	it('reads pictures, year and age', () => {
		const item = mapTeaser(
			show('100000-000-A', {
				mainImage: { url: 'https://api-cdn.arte.tv/img/v2/image/abc/__SIZE__?type=TEXT' },
				url: 'https://www.arte.tv/de/videos/100000-000-A/x/',
				credits: [{ code: 'PRODUCTION_YEAR', values: ['2008'] }],
				ageRating: 16
			})
		);
		expect(item).toMatchObject({
			id: 'arte:100000-000-A',
			imageUrl: 'https://api-cdn.arte.tv/img/v2/image/abc/640x360',
			posterUrl: 'https://api-cdn.arte.tv/img/v2/image/abc/1920x1080',
			pageUrl: 'https://www.arte.tv/de/videos/100000-000-A/x/',
			year: 2008,
			fsk: 16
		});
	});
});

describe('ARTE search', () => {
	const terms: SearchTerms = {
		q: 'x',
		type: 'all',
		audioDescription: false,
		subtitles: false,
		sort: 'relevance'
	};
	const next = '/api/emac/v4/de/web/zones/z/content?page=2&query=x';
	const content = (data: RawTeaser[]) => ({
		data,
		pagination: { pages: 5, totalCount: 100, links: { next: `https://api.arte.tv${next}` } }
	});
	const answers = {
		[searchPath('x')]: {
			zones: [{ content: content([show('100000-000-A'), collection('RC-028081')]) }]
		},
		[next]: content([show('100001-000-A'), show('100002-000-A')]),
		[next.replace('page=2', 'page=3')]: content([collection('RC-028082')])
	};

	it('shows series first and follows the pages ARTE links to', async () => {
		const { client } = fakeArte(answers);
		const first = await search(client, terms, 1);
		expect(first.items.map((entry) => entry.type)).toEqual(['series', 'film']);
		expect(first).toMatchObject({ total: 100, nextPage: 2 });
		expect((await search(client, terms, 2)).items).toHaveLength(2);
	});

	it('filters types itself, reading up to three pages', async () => {
		const { client } = fakeArte(answers);
		const result = await search(client, { ...terms, type: 'series' }, 1);
		expect(result.items.map((entry) => entry.id)).toEqual(['arte:RC-028081', 'arte:RC-028082']);
		// Two of five entries were series, so the total is scaled down alike
		expect(result).toMatchObject({ total: 40, nextPage: 4 });
	});

	it('does not follow links to other hosts', async () => {
		const evil = content([]);
		evil.pagination.links.next = 'https://evil.test/content?page=2';
		const { client } = fakeArte({ [searchPath('x')]: { zones: [{ content: evil }] } });
		await expect(search(client, terms, 2)).rejects.toThrow('Unerwartete API-Adresse');
	});

	it('is not asked for what it cannot filter or sort', () => {
		expect(unsupported('arte', { ...terms, sort: 'date' })).toContain('Sortierung');
		expect(unsupported('arte', { ...terms, audioDescription: true })).toContain('Audio');
		expect(unsupported('arte', { ...terms, subtitles: true })).toContain('Untertitel');
		expect(unsupported('arte', { ...terms, type: 'clip' })).toBeNull();
	});
});

describe('ARTE series', () => {
	const path = '/api/emac/v4/de/web/collections/RC-028081';
	const zone = (code: string, title: string, data: RawTeaser[]) => ({
		code,
		title,
		content: { data }
	});
	const episode = (id: string, number: number) =>
		show(id, { title: 'Hungry', subtitle: id, episodeInfo: { season: 1, episode: number } });

	it('takes the season from the list, which is more reliable than the entries', async () => {
		const { client } = fakeArte({
			[path]: {
				zones: [
					zone('collection_content_x', 'Hungry', [collection('RC-028081')]),
					zone('collection_subcollection_a', 'Hungry - Staffel 1', [episode('127262-001-A', 1)]),
					zone('collection_subcollection_b', 'Hungry - Staffel 2', [episode('127263-001-A', 1)])
				]
			}
		});
		const detail = await buildSeries(client, 'RC-028081');
		expect(detail.seasons.map((season) => season.number)).toEqual([1, 2]);
	});

	it("reads all pages of a magazine's videos and ignores its topics", async () => {
		const more = '/api/emac/v4/de/web/zones/z/content?page=2';
		const { client } = fakeArte({
			[path]: {
				zones: [
					zone('collection_content_x', 'Hungry', [collection('RC-028081', 'MAGAZINE')]),
					{
						code: 'collection_videos_x',
						content: {
							data: [episode('133252-002-A', 2)],
							pagination: { links: { next: `https://api.arte.tv${more}` } }
						}
					},
					zone('collection_subcollection_a', 'Topic', [episode('999999-000-A', 9)])
				]
			},
			[more]: { data: [episode('133252-001-A', 1)] }
		});
		const detail = await buildSeries(client, 'RC-028081');
		expect(detail.seasons).toHaveLength(1);
		expect(detail.seasons[0]?.number).toBeNull();
		expect(detail.seasons[0]?.episodes).toHaveLength(2);
	});
});

const master = async () =>
	parseMasterPlaylist(
		await readFile(new URL('./fixtures/arte-master.m3u8', import.meta.url), 'utf8'),
		'https://manifest-arte.akamaized.net/master.m3u8'
	);

describe('ARTE streams', () => {
	it('prefers H.264, German audio and the audio description', async () => {
		const streams = buildStreams(await master(), 5000, null);
		expect(streams.qualities.map((entry) => entry.id)).toEqual(['1080p', '720p', '432p']);
		expect(streams.audioTracks).toEqual(['main', 'ad']);
		const best = streams.qualities[0]?.stream;
		if (best?.kind !== 'hls') throw new Error('not adaptive');
		expect(best.tracks.main?.video).toContain('_v1080_crf_h264');
		expect(best.tracks.main?.audio).toContain('_aud_VOA-ALL');
		expect(best.tracks.ad?.audio).toContain('_aud_VAAUD');
		expect(best.tracks.main?.language).toBeUndefined();
	});

	it('never takes the mix for clear speech', async () => {
		const playlist = await master();
		const clear = playlist.audio.map((entry) => ({ ...entry, isClearSpeech: entry.isDefault }));
		expect(pickAudio({ ...playlist, audio: clear }, 'main')?.name).toBe('Französisch');
	});

	it('marks the language of a film without German audio', () => {
		const georgian = parseMasterPlaylist(
			`#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=1000,RESOLUTION=768x432,AUDIO="a"
v.m3u8
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="ka",NAME="Georgisch (Original)",DEFAULT=YES,URI="a.m3u8"
#EXT-X-MEDIA:TYPE=SUBTITLES,LANGUAGE="de",NAME="Deutsch (Für Gehörlose)",FORCED=NO,URI="sdh.m3u8"
#EXT-X-MEDIA:TYPE=SUBTITLES,LANGUAGE="de",NAME="Deutsch",FORCED=NO,URI="de.m3u8"
`,
			'https://example/master.m3u8'
		);
		const stream = buildStreams(georgian, null, null).qualities[0]?.stream;
		expect(stream?.kind === 'hls' && stream.tracks.main?.language).toBe('kat');
		expect(pickSubtitles(georgian, true)?.url).toBe('https://example/de.m3u8');
		expect(pickSubtitles(georgian, false)?.url).toBe('https://example/sdh.m3u8');
	});

	it('skips subtitles that only cover foreign passages', async () => {
		expect(pickSubtitles(await master(), false)?.name).toContain('Gehörlose');
	});

	it('resolves the subtitle file and explains a missing stream', async () => {
		const config = (attributes: object) => ({ data: { attributes } });
		const { client } = fakeArte({
			'/api/player/v2/config/de/100000-000-A': config({
				streams: [],
				error: { code: 'ERROR_AGE_RESTRICTION_16', message: 'Nur von 22 bis 6 Uhr.' }
			}),
			'/api/player/v2/config/de/100001-000-A': config({
				restriction: { geoblocking: { restrictedArea: true } }
			})
		});
		const source = new ArteSource(client);
		await expect(source.streams('100000-000-A')).rejects.toThrow('Jugendschutz: Nur von 22');
		await expect(source.streams('100001-000-A')).rejects.toThrow('in Ihrem Land');
		await expect(source.streams('RC-028081')).rejects.toThrow('kein Video');
	});
});

const BASE = 'https://cdn.test/';

/** A track as one MP4 file of which the playlist names consecutive pieces */
const filePlaylist = (name: string, ...extra: string[]) =>
	[
		'#EXTM3U',
		`#EXT-X-MAP:URI="${name}.mp4",BYTERANGE="100@0"`,
		'#EXTINF:6,',
		'#EXT-X-BYTERANGE:400@100',
		`${name}.mp4`,
		'#EXTINF:6,',
		// Without an offset, a piece follows the one before
		'#EXT-X-BYTERANGE:500',
		`${name}.mp4`,
		...extra,
		'#EXT-X-ENDLIST'
	].join('\n');

describe('playlist of one file', () => {
	it('is recognised', () => {
		expect(parseSingleFilePlaylist(filePlaylist('v'), `${BASE}v.m3u8`)).toEqual({
			url: `${BASE}v.mp4`,
			bytes: 1000
		});
	});

	it.each([
		['a gap', filePlaylist('v', '#EXT-X-BYTERANGE:10@2000', 'v.mp4')],
		['a second file', filePlaylist('v', '#EXT-X-BYTERANGE:10', 'w.mp4')],
		['a piece without range', filePlaylist('v', 'v.mp4')],
		['encryption', filePlaylist('v', '#EXT-X-KEY:METHOD=AES-128,URI="k"')],
		['no end', filePlaylist('v').replace('#EXT-X-ENDLIST', '')],
		['no header', filePlaylist('v').replace(/#EXT-X-MAP.*\n/, '')],
		['no https', filePlaylist('http://cdn.test/v')]
	])('is not assumed with %s', (_, text) => {
		expect(parseSingleFilePlaylist(text, `${BASE}v.m3u8`)).toBeNull();
	});
});

const URLS = { video: `${BASE}video.m3u8`, audio: `${BASE}audio.m3u8` };

/** Serves both playlists and their 1000 byte files, with range requests */
function fakeFiles() {
	const requested: string[] = [];
	const fetchImpl = (async (input: string | URL, init?: RequestInit) => {
		const name = new URL(input).pathname.slice(1);
		if (name.endsWith('.m3u8')) return new Response(filePlaylist(name.slice(0, -5)));
		const data = Buffer.alloc(1000, name[0]);
		const headers = { 'content-length': '1000', 'accept-ranges': 'bytes' };
		if (init?.method === 'HEAD') return new Response(null, { headers });
		const range = /bytes=(\d+)-(\d+)/.exec(new Headers(init?.headers).get('range') ?? '');
		requested.push(name);
		return new Response(data.subarray(Number(range?.[1]), Number(range?.[2]) + 1), {
			status: 206
		});
	}) as typeof fetch;
	return { fetchImpl, requested };
}

describe('downloading files of an adaptive stream', () => {
	const options = (fetchImpl: typeof fetch) => ({
		key: '1080p/main',
		connections: 2,
		signal: new AbortController().signal,
		onProgress: () => {},
		fetchImpl
	});

	async function fetchFiles(directory: string, cdn = fakeFiles()) {
		const playlists = await loadPlaylists(URLS, new AbortController().signal, cdn.fetchImpl);
		if (playlists?.kind !== 'files') throw new Error('expected files');
		const result = await downloadFiles(playlists, directory, options(cdn.fetchImpl));
		return { result, requested: cdn.requested };
	}

	it('saves both files and does not load them again', async () => {
		const directory = path.join(await temporaryDirectory(), 'work');
		const { result } = await fetchFiles(directory);

		expect(result).toEqual({ video: 'video.mp4', audio: 'audio.mp4', bytes: 2000 });
		expect(await readFile(path.join(directory, 'audio.mp4'))).toEqual(Buffer.alloc(1000, 'a'));
		expect((await fetchFiles(directory)).requested).toEqual([]);
	});

	it('is merged by the runner, which warns about missing German audio', async () => {
		const directories = processing(await temporaryDirectory());
		const target = stagedFile(directories.stagingDir, 'Filme/film/film.mp4');
		const merges: RemuxOptions[] = [];
		const runner = createRunner({
			...directories,
			streams: async () => ({
				audioTracks: ['main'],
				captionsUrl: null,
				durationSeconds: 12,
				qualities: [
					{
						id: '1080p',
						kind: 'hls',
						height: 1080,
						sizeBytes: null,
						stream: { kind: 'hls', tracks: { main: { ...URLS, language: 'kat' } } }
					}
				]
			}),
			ffmpegPath: 'ffmpeg',
			connections: 2,
			fetchImpl: fakeFiles().fetchImpl,
			remux: async (remux) => {
				merges.push(remux);
				const { writeFile } = await import('node:fs/promises');
				await writeFile(remux.output, 'merged');
			}
		});
		const job = activeJob(newJob('film'));

		const result = await runner.run(job, new AbortController().signal, reportInto(job));

		expect(merges[0]).toMatchObject({
			source: 'files',
			video: 'video.mp4',
			audio: 'audio.mp4',
			language: 'kat',
			cwd: segmentDirectory(target)
		});
		expect(result.warning).toContain('Originalton');
		expect(existsSync(segmentDirectory(target))).toBe(false);
	});

	it('reads the files as MP4 only and tags their language', () => {
		const args = ffmpegArguments({
			video: 'video.mp4',
			audio: 'audio.mp4',
			source: 'files',
			language: 'kat',
			output: 'out.part'
		}).join(' ');
		expect(args).toContain('-protocol_whitelist file -f mov -i video.mp4');
		expect(args).toContain('language=kat');
		expect(args).not.toContain('http');
	});
});
