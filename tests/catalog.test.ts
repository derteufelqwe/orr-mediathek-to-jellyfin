import { describe, expect, it, vi } from 'vitest';
import { Catalog, mergeResults } from '../src/lib/server/catalog.ts';
import { Pipeline } from '../src/lib/server/pipeline/pipeline.ts';
import { JsonStore } from '../src/lib/server/json-store.ts';
import { Library } from '../src/lib/server/library.ts';
import type { Source, SourcePage } from '../src/lib/server/sources/source.ts';
import { parseItemKey, type SourceId } from '../src/lib/shared/sources.ts';
import type { SearchQuery } from '../src/lib/shared/types.ts';
import { item, temporaryDirectories } from './helpers.ts';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

const query: SearchQuery = {
	q: 'x',
	type: 'all',
	audioDescription: false,
	subtitles: false,
	sort: 'relevance',
	sources: ['zdf', 'ard'],
	cursor: null
};

const found = (...ids: string[]) => ids.map((id) => item({ id }));

const source = (id: SourceId, search: Source['search']): Source => ({
	id,
	search: vi.fn(search),
	detail: vi.fn(),
	streams: vi.fn()
});

const page = (ids: string[], nextPage: number | null = null): SourcePage => ({
	items: found(...ids),
	total: ids.length,
	nextPage
});

describe('item keys', () => {
	it('names the source and checks the shape of its id', () => {
		expect(parseItemKey('zdf:a.b-1')).toEqual({ source: 'zdf', nativeId: 'a.b-1' });
		expect(parseItemKey('ard:Y3JpZDov')).toEqual({ source: 'ard', nativeId: 'Y3JpZDov' });
		for (const bad of ['zdf', 'zdfx', 'zdf:', 'zdf:../x', 'ard:a.b-123456', 'arte:abc']) {
			expect(parseItemKey(bad), bad).toBeNull();
		}
	});
});

describe('merging results', () => {
	const ids = (items: { id: string }[]) => items.map((entry) => entry.id);

	it('lets the sources take turns', () => {
		const merged = mergeResults([found('a', 'b', 'c'), found('1'), []], 'relevance');
		expect(ids(merged)).toEqual(['a', '1', 'b', 'c']);
	});

	it('puts the newest first', () => {
		const dated = (id: string, airedAt: string | null) => item({ id, airedAt });
		const merged = mergeResults(
			[
				[dated('a', '2026-05-01'), dated('b', '2026-01-01')],
				[dated('series', null), dated('1', '2026-03-01')]
			],
			'date'
		);
		expect(ids(merged)).toEqual(['series', 'a', '1', 'b']);
	});
});

describe('searching several sources', () => {
	it('remembers where each source continues', async () => {
		const zdf = source('zdf', async () => page(['z'], 3));
		const ard = source('ard', async () => page(['a']));
		const catalog = new Catalog([zdf, ard]);

		const first = await catalog.search(query);
		expect(first).toMatchObject({ total: 2, next: { zdf: 3 }, skipped: [], failed: [] });

		await catalog.search({ ...query, cursor: first.next });
		expect(zdf.search).toHaveBeenLastCalledWith(expect.anything(), 3);
		expect(ard.search).toHaveBeenCalledTimes(1);
	});

	it('does not ask a source for what it does not have', async () => {
		const ard = source('ard', async () => page(['a']));
		const catalog = new Catalog([source('zdf', async () => page(['z'])), ard]);

		const result = await catalog.search({ ...query, type: 'clip' });

		expect(result.items.map((entry) => entry.id)).toEqual(['z']);
		expect(result.skipped).toEqual([{ source: 'ard', reason: 'keine Clips' }]);
		expect(ard.search).not.toHaveBeenCalled();
	});

	it('shows what it got if one source fails', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const broken = async (): Promise<SourcePage> => {
			throw new Error('ARD ist nicht erreichbar.');
		};
		const catalog = new Catalog([source('zdf', async () => page(['z'])), source('ard', broken)]);

		const result = await catalog.search(query);
		expect(result.items).toHaveLength(1);
		expect(result.failed).toEqual([{ source: 'ard', message: 'ARD ist nicht erreichbar.' }]);

		// A later page that failed can be asked for again
		const later = await catalog.search({ ...query, cursor: { zdf: 2, ard: 1 } });
		expect(later.next).toEqual({ ard: 1 });

		await expect(catalog.search({ ...query, sources: ['ard'] })).rejects.toThrow('ARD');
		vi.restoreAllMocks();
	});

	it('routes an item to its source', async () => {
		const ard = source('ard', async () => page([]));
		vi.mocked(ard.detail).mockResolvedValue({ kind: 'video', item: item() });
		const catalog = new Catalog([ard]);
		await catalog.detail('ard:abcdefgh');
		expect(ard.detail).toHaveBeenCalledWith('abcdefgh');
		expect(() => catalog.detail('zdf:x')).toThrow('Diesen Titel');
	});
});

describe('data from before there were several sources', () => {
	const directory = temporaryDirectories();

	it('gets ZDF ids', async () => {
		const root = await directory();
		await writeFile(path.join(root, 'film.mp4'), '');
		await writeFile(path.join(root, 'library.json'), JSON.stringify({ 'folge-1': 'film.mp4' }));
		const old: Record<string, unknown> = { ...item({ id: 'folge-1', seriesId: 'serie-1' }) };
		delete old.source;
		delete old.pageUrl;
		await writeFile(
			path.join(root, 'queue.json'),
			JSON.stringify({ jobs: [{ id: 'j', state: 'done', item: old }], batches: [] })
		);

		const library = new Library(path.join(root, 'library.json'), root);
		await library.load();
		const queue = new Pipeline({
			library,
			store: new JsonStore(path.join(root, 'queue.json')),
			parallelLimit: 1,
			runner: { run: vi.fn(), discard: vi.fn() }
		});
		await queue.load();

		expect(queue.snapshot().library).toEqual(['zdf:folge-1']);
		expect(queue.snapshot().jobs[0]?.source).toMatchObject({ kind: 'mediathek' });
		const [job] = queue.snapshot().jobs;
		expect(job?.source.kind === 'mediathek' && job.source.item).toMatchObject({
			id: 'zdf:folge-1',
			seriesId: 'zdf:serie-1',
			source: 'zdf',
			pageUrl: null
		});
	});
});
