import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { speedMeter } from '../src/lib/server/download/speed.ts';
import { retrying, runAllOrAbort } from '../src/lib/server/download/transfer.ts';
import {
	partPath,
	partStatePath,
	segmentDirectory
} from '../src/lib/server/download/work-files.ts';
import { parseFsk, uniqueById } from '../src/lib/server/sources/items.ts';
import { percent } from '../src/lib/shared/format.ts';
import { estimateBytes } from '../src/lib/shared/quality.ts';
import { allEpisodes, groupSeasons, numberedSeasons } from '../src/lib/shared/seasons.ts';
import { splitItemKey } from '../src/lib/shared/sources.ts';
import { item } from './helpers.ts';

afterEach(() => vi.useRealTimers());

const live = () => new AbortController().signal;

describe('running tasks side by side', () => {
	it('runs every entry with no more than the given number at once', async () => {
		const done: number[] = [];
		let running = 0;
		let most = 0;
		await runAllOrAbort([1, 2, 3, 4, 5], 2, live(), async (entry) => {
			most = Math.max(most, ++running);
			await Promise.resolve();
			running--;
			done.push(entry);
		});
		expect(done.sort()).toEqual([1, 2, 3, 4, 5]);
		expect(most).toBe(2);
	});

	it('stops the others after a failure and reports that one', async () => {
		const started: string[] = [];
		let stopped = false;
		const run = runAllOrAbort(['slow', 'bad', 'never'], 2, live(), async (entry, signal) => {
			started.push(entry);
			if (entry === 'bad') throw new Error('broken');
			await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()));
			stopped = true;
			signal.throwIfAborted();
		});
		await expect(run).rejects.toThrow('broken');
		expect(stopped).toBe(true);
		expect(started).toEqual(['slow', 'bad']);
	});
});

describe('retrying', () => {
	it('gives up after three failures in a row', async () => {
		const attempt = vi.fn(async () => {
			throw new Error('offline');
		});
		await expect(retrying(live(), attempt)).rejects.toThrow('Download abgebrochen: offline');
		expect(attempt).toHaveBeenCalledTimes(3);
	});

	it('starts counting again after an attempt that got somewhere', async () => {
		let calls = 0;
		const attempt = async () => {
			if (++calls < 6) throw new Error('cut off');
			return calls;
		};
		await expect(retrying(live(), attempt, () => true)).resolves.toBe(6);
	});

	it('does not repeat what was aborted', async () => {
		const controller = new AbortController();
		const attempt = vi.fn(async () => {
			controller.abort(new Error('paused'));
			throw new Error('connection closed');
		});
		await expect(retrying(controller.signal, attempt)).rejects.toThrow('paused');
		expect(attempt).toHaveBeenCalledOnce();
	});
});

describe('speed meter', () => {
	it('measures over a second, ignoring what was there at the start', () => {
		vi.useFakeTimers();
		const measure = speedMeter();
		expect(measure(5000)).toBeNull();
		vi.advanceTimersByTime(500);
		expect(measure(6000)).toBeNull();
		vi.advanceTimersByTime(1500);
		expect(measure(9000)).toBe(2000);
	});
});

describe('small helpers', () => {
	it('names the files of an unfinished download', () => {
		const file = path.join('movies', 'Film.mp4');
		expect(partPath(file)).toBe(`${file}.part`);
		expect(partStatePath(partPath(file))).toBe(`${file}.part.json`);
		expect(segmentDirectory(file)).toBe(path.join('movies', '.Film.mp4.segments'));
	});

	it('splits keys, reads age ratings and estimates sizes', () => {
		expect(splitItemKey('zdf:a:b')).toEqual({ source: 'zdf', nativeId: 'a:b' });
		expect(splitItemKey('plain')).toEqual({ source: '', nativeId: 'plain' });
		expect([parseFsk('fsk12'), parseFsk(0), parseFsk('none'), parseFsk(null)]).toEqual([
			12,
			0,
			null,
			null
		]);
		expect(estimateBytes('720p', 8)).toBe(2_600_000);
		expect(percent(0.999)).toBe(99);
	});

	it('keeps the last entry of an id in the place of the first', () => {
		const items = [
			{ id: 'a', n: 1 },
			{ id: 'b', n: 2 },
			{ id: 'a', n: 3 }
		];
		expect(uniqueById(items)).toEqual([
			{ id: 'a', n: 3 },
			{ id: 'b', n: 2 }
		]);
	});

	it('tells numbered seasons from the rest', () => {
		const seasons = groupSeasons([
			item({ id: 'zdf:x', season: null }),
			item({ id: 'zdf:y', season: 2 })
		]);
		expect(numberedSeasons(seasons).map((season) => season.number)).toEqual([2]);
		expect(allEpisodes(seasons).map((episode) => episode.id)).toEqual(['zdf:y', 'zdf:x']);
	});
});
