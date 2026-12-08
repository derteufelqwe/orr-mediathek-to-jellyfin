import { describe, expect, it } from 'vitest';
import { formatTimeLeft } from '../src/lib/shared/format.ts';
import {
	DEFAULT_FOLDERS,
	DEFAULT_PATTERN,
	defaultFileName,
	nameProblem,
	planSeries,
	safeName,
	singleTarget
} from '../src/lib/shared/naming.ts';
import { selectQuality } from '../src/lib/shared/quality.ts';
import { rateMeter } from '../src/lib/shared/rate.ts';
import type { Job, QualityOption, SeriesNaming } from '../src/lib/shared/types.ts';
import { moveUnit, queueSections, unitKey } from '../src/lib/shared/units.ts';
import { activeJob, item, newJob } from './helpers.ts';

const naming: SeriesNaming = {
	seriesTitle: 'Der Bergdoktor',
	seriesFolder: 'Der Bergdoktor',
	pattern: DEFAULT_PATTERN,
	seasonFolders: true,
	skipExisting: true
};
const nothing = { library: new Set<string>(), pending: new Set<string>() };

describe('names', () => {
	it.each(['', '  ', '..', '.hidden', 'a/b', 'a\\b', 'a:b', 'CON', 'ende.', 'x'.repeat(181)])(
		'rejects %j',
		(name) => expect(nameProblem(name)).not.toBeNull()
	);

	it('turns titles into safe path segments', () => {
		expect(safeName('Wer bin ich? / Teil 1: "Los"')).toBe('Wer bin ich Teil 1 Los');
		expect(safeName('../..')).toBe('Unbenannt');
		expect(safeName('NUL')).toBe('_NUL');
	});

	it('follows the Jellyfin layout', () => {
		const episode = item();
		expect(defaultFileName(episode)).toBe('Der Bergdoktor - S02E03 - Herzschmerzen');
		expect(singleTarget(episode, DEFAULT_FOLDERS, 'shows', 'Datei')).toBe(
			'shows/Der Bergdoktor/Season 02/Datei.mp4'
		);
		const film = item({ type: 'film', title: 'Skyfall', year: 2012, seriesTitle: null });
		expect(defaultFileName(film)).toBe('Skyfall (2012)');
		expect(singleTarget(film, DEFAULT_FOLDERS, 'movies', 'Skyfall (2012)')).toBe(
			'movies/Skyfall (2012)/Skyfall (2012).mp4'
		);
	});

	it('uses the configured folder names', () => {
		const folders = { movies: 'Filme', shows: 'Serien', clips: 'Kurzes' };
		expect(singleTarget(item(), folders, 'shows', 'x')).toBe(
			'Serien/Der Bergdoktor/Season 02/x.mp4'
		);
		expect(singleTarget(item(), folders, 'clips', 'x')).toBe('Kurzes/x/x.mp4');
		expect(planSeries([item()], naming, folders, nothing).rows[0]?.target).toMatch(
			/^Serien\/Der Bergdoktor\//
		);
	});

	it('names episodes without numbers by air date', () => {
		const episode = item({ season: null, episode: null });
		expect(defaultFileName(episode)).toBe('Der Bergdoktor - 2026-01-15 - Herzschmerzen');
		expect(singleTarget(episode, DEFAULT_FOLDERS, 'shows', 'x')).toBe(
			'shows/Der Bergdoktor/Season 2026/x.mp4'
		);
	});
});

describe('series plan', () => {
	const episodes = [item({ id: 'a', episode: 1 }), item({ id: 'b', episode: 2 })];

	it('skips what is already there, unless it should be replaced', () => {
		const known = { library: new Set(['a']), pending: new Set<string>() };
		const skipping = planSeries(episodes, naming, DEFAULT_FOLDERS, known);
		expect(skipping.selected.map((row) => row.episode.id)).toEqual(['b']);

		const all = { ...naming, skipExisting: false };
		const replacing = planSeries(episodes, all, DEFAULT_FOLDERS, known);
		expect(replacing.selected).toHaveLength(2);
		expect(replacing.selected[0]?.overwrite).toBe(true);
		expect(replacing.selected[1]?.overwrite).toBe(false);
	});

	it('never selects episodes that are already queued', () => {
		const known = { ...nothing, pending: new Set(['b']) };
		const plan = planSeries(episodes, naming, DEFAULT_FOLDERS, known);
		expect(plan.selected.map((row) => row.episode.id)).toEqual(['a']);
	});

	it('detects episodes that would share a file name', () => {
		const same = { ...naming, pattern: '{Serie}' };
		const plan = planSeries(episodes, same, DEFAULT_FOLDERS, nothing);
		expect(plan.problem).toMatch('denselben Dateinamen');
	});

	it.each([
		[{ seriesFolder: '../x' }],
		[{ pattern: '../{Folge}' }],
		[{ pattern: ' ' }],
		[{ seriesTitle: '' }]
	])('rejects %j', (change) => {
		const plan = planSeries(episodes, { ...naming, ...change }, DEFAULT_FOLDERS, nothing);
		expect(plan.problem).not.toBeNull();
	});
});

describe('quality selection', () => {
	const option = (id: string, height: number | null = null): QualityOption => ({
		id,
		kind: height ? 'hls' : 'file',
		height,
		sizeBytes: null
	});
	const options = [option('veryhigh'), option('720p50', 720), option('1080p50', 1080)];

	it('takes the highest resolution as best', () => {
		expect(selectQuality(options, 'best').id).toBe('1080p50');
	});

	it('matches an exact id, then the resolution, then the closest one', () => {
		expect(selectQuality(options, 'veryhigh').id).toBe('veryhigh');
		expect(selectQuality(options, '720p').id).toBe('720p50');
		expect(selectQuality(options, '360p').id).toBe('720p50');
		expect(selectQuality(options, '2160p').id).toBe('1080p50');
	});

	it('fails without any option', () => {
		expect(() => selectQuality([], 'best')).toThrow();
	});
});

describe('queue units', () => {
	const job = (id: string, state: Job['state'], batchId: string | null = null): Job =>
		activeJob(newJob(id, { batchId }), { id, state });
	const batches = [{ id: 'B', label: 'Staffel 1' }];

	it('moves a batch as one block', () => {
		const jobs = [job('a', 'queued'), job('b', 'queued', 'B'), job('c', 'queued', 'B')];
		const moved = moveUnit(jobs, 'batch:B', unitKey(jobs[0] as Job));
		expect(moved.map((entry) => entry.id)).toEqual(['b', 'c', 'a']);
	});

	it('keeps the finished jobs of a partly failed batch visible', () => {
		const jobs = [job('a', 'done', 'B'), job('b', 'failed', 'B')];
		const sections = queueSections(jobs, batches);
		expect(sections.finished).toHaveLength(1);
		expect(sections.failed.map((entry) => entry.id)).toEqual(['b']);
		expect(sections.waiting).toHaveLength(0);
	});

	it('shows a batch with an active job as running', () => {
		const jobs = [job('a', 'active', 'B'), job('b', 'queued', 'B'), job('c', 'queued')];
		const sections = queueSections(jobs, batches);
		expect(sections.running.map((unit) => unit.key)).toEqual(['batch:B']);
		expect(sections.waiting.map((unit) => unit.key)).toEqual(['job:c']);
	});
});

describe('time left', () => {
	it.each([
		[0, 'noch 1 Sek.'],
		[44.2, 'noch 45 Sek.'],
		[200, 'noch 3 Min. 20 Sek.'],
		[3600, 'noch 1 Std. 0 Min.'],
		[3890, 'noch 1 Std. 5 Min.']
	])('describes %d seconds', (seconds, text) => expect(formatTimeLeft(seconds)).toBe(text));
});

describe('rate meter', () => {
	const meter = () => {
		let time = 0;
		const measure = rateMeter(() => time);
		return (at: number, bytes: number) => {
			time = at;
			return measure(bytes);
		};
	};

	it('needs a second of data', () => {
		const at = meter();
		expect(at(0, 0)).toBeNull();
		expect(at(500, 500)).toBeNull();
		expect(at(1000, 2000)).toBe(2000);
	});

	it('averages over the last seconds only', () => {
		const at = meter();
		for (let second = 0; second <= 5; second++) at(second * 1000, second * 100);
		// One fast second counts for a fifth
		expect(at(6000, 1500)).toBe(280);
		for (let second = 7; second <= 11; second++) at(second * 1000, 1500 + (second - 6) * 10);
		expect(at(12000, 1560)).toBe(10);
	});

	it('starts over when bytes are lost', () => {
		const at = meter();
		at(0, 0);
		at(1000, 800);
		expect(at(2000, 400)).toBeNull();
		expect(at(3000, 500)).toBe(100);
	});
});
