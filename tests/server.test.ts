import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
	distinctFolders,
	folderName,
	integer,
	optional,
	optionalHttpUrl,
	required
} from '../src/lib/server/config.ts';
import { queueSeries, queueSingle, type DownloadServices } from '../src/lib/server/downloads.ts';
import { Jellyfin } from '../src/lib/server/jellyfin.ts';
import { resolveInside } from '../src/lib/server/paths.ts';
import { downloadRequest, searchQuery } from '../src/lib/server/requests.ts';
import { DEFAULT_FOLDERS, DEFAULT_PATTERN } from '../src/lib/shared/naming.ts';
import type { SeriesDownloadRequest, SingleDownloadRequest } from '../src/lib/shared/types.ts';
import { item } from './helpers.ts';

const single: SingleDownloadRequest = {
	kind: 'single',
	itemId: 'zdf:folge-100',
	fileName: 'Datei',
	folder: 'movies',
	options: { quality: 'best', audio: 'main', subtitles: true, writeNfo: true },
	metadata: { title: 'T', year: null, genre: '', plot: '' }
};

describe('configuration', () => {
	it('requires and defaults values', () => {
		expect(() => required('DOWNLOAD_DIR')('  ')).toThrow('DOWNLOAD_DIR must be set');
		expect(optional('./data')(undefined)).toBe('./data');
		expect(integer('N', 2, 1, 8)('')).toBe(2);
		expect(integer('N', 2, 1, 8)('4')).toBe(4);
		for (const value of ['0', '9', '1.5', 'zwei']) {
			expect(() => integer('N', 2, 1, 8)(value)).toThrow('from 1 to 8');
		}
		expect(optionalHttpUrl('U')(undefined)).toBe('');
		expect(() => optionalHttpUrl('U')('file:///etc')).toThrow('http');
	});

	it('accepts only plain, distinct library folders', () => {
		expect(folderName('MOVIES_FOLDER', 'movies')('  ')).toBe('movies');
		expect(folderName('MOVIES_FOLDER', 'movies')('Filme')).toBe('Filme');
		for (const value of ['../x', 'a/b', 'C:', '..']) {
			expect(() => folderName('MOVIES_FOLDER', 'movies')(value), value).toThrow('MOVIES_FOLDER');
		}
		expect(distinctFolders(DEFAULT_FOLDERS)).toEqual(DEFAULT_FOLDERS);
		expect(() => distinctFolders({ ...DEFAULT_FOLDERS, clips: 'Movies' })).toThrow('differ');
	});
});

describe('request validation', () => {
	it('accepts a download request', () => {
		expect(downloadRequest(single)).toEqual(single);
	});

	it.each([
		null,
		{ ...single, kind: 'other' },
		{ ...single, itemId: '../x' },
		{ ...single, itemId: 'folge-100' },
		{ ...single, itemId: 'zdf:../x' },
		{ ...single, itemId: 'ard:abc/def-123456' },
		{ ...single, itemId: 'arte:folge-100' },
		{ ...single, folder: '..' },
		{ ...single, options: { ...single.options, audio: 'en' } },
		{ ...single, metadata: { ...single.metadata, year: '2026' } }
	])('rejects %j', (body) => {
		expect(() => downloadRequest(body)).toThrow('Ungültige Anfrage');
	});

	it('reads the search parameters', () => {
		expect(searchQuery(new URLSearchParams('q= bond &ad=1'))).toMatchObject({
			q: 'bond',
			type: 'all',
			audioDescription: true,
			sources: ['zdf', 'ard', 'arte'],
			cursor: null
		});
		expect(searchQuery(new URLSearchParams('src=ard&cursor=ard:2,zdf:3'))).toMatchObject({
			sources: ['ard'],
			cursor: { ard: 2, zdf: 3 }
		});
		for (const bad of [
			'src=',
			'src=orf',
			'cursor=zdf',
			'cursor=zdf:-1',
			'cursor=zdf:501',
			'cursor=x:1'
		]) {
			expect(() => searchQuery(new URLSearchParams(bad)), bad).toThrow('Ungültige Anfrage');
		}
	});

	it('keeps paths inside the download directory', () => {
		const root = path.resolve('library');
		expect(resolveInside(root, 'Filme/a.mp4')).toBe(path.join(root, 'Filme', 'a.mp4'));
		for (const bad of ['../a', 'Filme/../../a', '/etc/passwd', 'C:/x', 'a\\..\\b', '']) {
			expect(() => resolveInside(root, bad), bad).toThrow('Ungültiger Zielpfad');
		}
	});
});

describe('queueing', () => {
	const episodes = [item({ id: 'a', episode: 1 }), item({ id: 'b', episode: 2 })];

	function services() {
		const add = vi.fn();
		const value: DownloadServices = {
			catalog: {
				video: async () => item(),
				series: async () => ({
					series: item({ id: 'zdf:serie-100', type: 'series', description: 'Über die Serie' }),
					seasons: [{ number: 2, episodes }]
				})
			},
			queue: {
				add,
				pendingItemIds: () => new Set<string>(),
				snapshot: () => ({ jobs: [], batches: [], library: ['a'] })
			},
			folders: DEFAULT_FOLDERS
		};
		return { value, add };
	}

	it('rejects file names with path characters', async () => {
		const { value, add } = services();
		await expect(queueSingle(value, { ...single, fileName: '../x' })).rejects.toThrow('Dateiname');
		expect(add).not.toHaveBeenCalled();
	});

	it('queues the wanted episodes as one batch', async () => {
		const { value, add } = services();
		const request: SeriesDownloadRequest = {
			kind: 'series',
			seriesId: 'zdf:serie-100',
			episodeIds: ['a', 'b', 'not-part-of-it'],
			label: 'Staffel 2',
			naming: {
				seriesTitle: 'Der Bergdoktor',
				seriesFolder: 'Bergdoktor',
				pattern: DEFAULT_PATTERN,
				seasonFolders: true,
				skipExisting: true
			},
			options: single.options
		};
		await expect(queueSeries(value, request)).resolves.toBe(1);
		const [jobs, batch] = add.mock.calls[0] ?? [];
		expect(jobs).toHaveLength(1);
		expect(jobs[0]).toMatchObject({
			target: 'shows/Bergdoktor/Season 02/Der Bergdoktor - S02E02 - Herzschmerzen.mp4',
			batchId: batch.id,
			series: { folder: 'Bergdoktor', description: 'Über die Serie' }
		});
	});
});

describe('Jellyfin', () => {
	it('is off without address and key', async () => {
		const jellyfin = new Jellyfin('', '');
		expect(jellyfin.configured).toBe(false);
		await expect(jellyfin.isConnected()).resolves.toBe(false);
		await expect(jellyfin.scanLibrary()).rejects.toThrow('nicht eingerichtet');
	});

	it('checks the connection and starts a scan', async () => {
		const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
		const jellyfin = new Jellyfin('http://host:8096/jellyfin', 'key', fetchImpl);
		await expect(jellyfin.isConnected()).resolves.toBe(true);
		await jellyfin.scanLibrary();

		expect(fetchImpl.mock.calls.map(([url, init]) => [String(url), init?.method])).toEqual([
			['http://host:8096/jellyfin/System/Info', 'GET'],
			['http://host:8096/jellyfin/Library/Refresh', 'POST']
		]);
		expect(new Headers(fetchImpl.mock.calls[0]?.[1]?.headers).get('Authorization')).toBe(
			'MediaBrowser Token="key"'
		);
	});

	it('reports a rejected key', async () => {
		const jellyfin = new Jellyfin('http://host', 'bad', async () => {
			return new Response('', { status: 401 });
		});
		await expect(jellyfin.isConnected()).resolves.toBe(false);
		await expect(jellyfin.scanLibrary()).rejects.toThrow('401');
	});
});
