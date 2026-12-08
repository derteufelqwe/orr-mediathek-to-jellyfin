import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { UploadReceiver } from '../src/lib/server/pipeline/uploads.ts';
import { uploadRequest } from '../src/lib/server/requests.ts';
import { queueUpload, type UploadServices } from '../src/lib/server/uploads.ts';
import { DEFAULT_FOLDERS, guessEpisode, planUpload } from '../src/lib/shared/naming.ts';
import type { JobSpec, UploadRequest } from '../src/lib/shared/types.ts';
import { temporaryDirectories } from './helpers.ts';

const temporaryDirectory = temporaryDirectories();

const body = (text: string) => new Blob([text]).stream() as ReadableStream<Uint8Array>;

/** A body whose connection breaks after the first block */
const broken = (text: string) => {
	let sent = false;
	return new ReadableStream<Uint8Array>({
		pull(controller) {
			if (sent) return controller.error(new Error('connection lost'));
			sent = true;
			controller.enqueue(new TextEncoder().encode(text));
		}
	});
};

describe('receiving a file', () => {
	async function setUp(size: number, idleMs?: number) {
		const receiver = new UploadReceiver(idleMs);
		const file = path.join(await temporaryDirectory(), 'staged', 'a.mkv');
		const controller = new AbortController();
		const done = receiver.receive('1', file, size, controller.signal, () => {});
		done.catch(() => {});
		return { receiver, file, done, controller };
	}

	it('assembles the file from its parts', async () => {
		const { receiver, file, done } = await setUp(10);

		await expect(receiver.write('1', 0, body('hello'))).resolves.toBe(5);
		// A part sent twice is not written again
		await expect(receiver.write('1', 0, body('xxxxx'))).resolves.toBe(5);
		await expect(receiver.write('1', 5, body('world'))).resolves.toBe(10);

		await done;
		expect(await readFile(file, 'utf8')).toBe('helloworld');
		await expect(receiver.write('1', 10, body('x'))).rejects.toThrow('keine Daten erwartet');
	});

	it('continues where a broken part started', async () => {
		const { receiver, file, done } = await setUp(10);
		await receiver.write('1', 0, body('hello'));

		await expect(receiver.write('1', 5, broken('wor'))).rejects.toThrow('unterbrochen');
		await receiver.write('1', 5, body('world'));

		await done;
		expect(await readFile(file, 'utf8')).toBe('helloworld');
	});

	it('does not take more than announced', async () => {
		const { receiver } = await setUp(3);
		await expect(receiver.write('1', 0, body('hello'))).rejects.toThrow('unterbrochen');
	});

	it('gives up if the browser stays away, and removes what it has', async () => {
		const { receiver, file, done } = await setUp(10, 200);
		await receiver.write('1', 0, body('hello'));

		await expect(done).rejects.toThrow('keine Daten mehr');
		expect(existsSync(`${file}.part`)).toBe(false);
	});

	it('stops with the job', async () => {
		const { done, controller } = await setUp(10);
		controller.abort();
		await expect(done).rejects.toThrow(/abort/i);
	});
});

const film: UploadRequest = {
	kind: 'film',
	title: 'Spectre: 007',
	year: 2015,
	file: { name: 'bond.MKV', size: 100 }
};

const series: UploadRequest = {
	kind: 'series',
	seriesTitle: 'Tatort',
	season: 2,
	episodes: [
		{ name: 'one.mp4', size: 10, episode: 1, title: 'Anfang' },
		{ name: 'two.avi', size: 10, episode: 2, title: ' ' }
	]
};

describe('upload names', () => {
	it('follow the Jellyfin conventions', () => {
		expect(planUpload(film, DEFAULT_FOLDERS).map(({ target }) => target)).toEqual([
			'movies/Spectre 007 (2015)/Spectre 007 (2015).mkv'
		]);
		expect(planUpload(series, DEFAULT_FOLDERS).map(({ target }) => target)).toEqual([
			'shows/Tatort/Season 02/Tatort - S02E01 - Anfang.mp4',
			'shows/Tatort/Season 02/Tatort - S02E02.avi'
		]);
	});

	it('reads episode numbers from file names', () => {
		expect(guessEpisode('Serie.S02E03.Der.Titel.mkv')).toEqual({
			season: 2,
			episode: 3,
			title: 'Der Titel'
		});
		expect(guessEpisode('film.mkv')).toBeNull();
	});
});

describe('upload requests', () => {
	it('accepts videos with a title', () => {
		expect(uploadRequest(film)).toEqual(film);
		expect(uploadRequest(series)).toEqual(series);
		expect(() => uploadRequest({ ...film, title: ' ' })).toThrow('Titel');
		expect(() => uploadRequest({ ...film, file: { name: 'a.exe', size: 1 } })).toThrow(
			'Dateiformat'
		);
		expect(() => uploadRequest({ ...film, file: { name: 'a.mp4', size: 0 } })).toThrow('size');
		expect(() => uploadRequest({ ...series, episodes: [] })).toThrow('episodes');
	});

	async function services(free: number | null = null) {
		const downloadDir = await temporaryDirectory();
		const added: JobSpec[] = [];
		const value: UploadServices = {
			pipeline: {
				add: (jobs) => {
					added.push(...jobs);
					return jobs.map((_, index) => String(index));
				}
			},
			folders: DEFAULT_FOLDERS,
			downloadDir,
			stagingSpace: async () => free
		};
		return { value, added, downloadDir };
	}

	it('queues one job per file', async () => {
		const { value, added } = await services();
		await expect(queueUpload(value, series)).resolves.toEqual(['0', '1']);
		expect(added[1]).toMatchObject({
			source: { kind: 'upload', originalName: 'two.avi', size: 10 },
			metadata: { title: 'Folge 2' },
			series: { title: 'Tatort' }
		});
		expect(added[0]?.batchId).toBe(added[1]?.batchId);
	});

	it('refuses what is already there, does not fit or collides', async () => {
		const { value, added, downloadDir } = await services(50);
		await expect(queueUpload(value, film)).rejects.toThrow('Zu wenig Platz');

		const folder = path.join(downloadDir, 'movies', 'Spectre 007 (2015)');
		await mkdir(folder, { recursive: true });
		await writeFile(path.join(folder, 'Spectre 007 (2015).mp4'), '');
		await expect(queueUpload(value, film)).rejects.toThrow('existiert bereits');

		const twice = { ...series, episodes: [series.episodes[0]!, series.episodes[0]!] };
		await expect(queueUpload(value, twice)).rejects.toThrow('denselben Namen');
		expect(added).toEqual([]);
	});
});
