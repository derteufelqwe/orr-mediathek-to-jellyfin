/**
 * Checks the ZDF client against the live Mediathek: `pnpm smoke "Der Bergdoktor"`.
 * Nothing is downloaded.
 */
import { Catalog } from '../src/lib/server/zdf/catalog.ts';
import { ZdfClient } from '../src/lib/server/zdf/client.ts';
import type { SearchQuery } from '../src/lib/shared/types.ts';

const catalog = new Catalog(new ZdfClient());
const base: SearchQuery = {
	q: process.argv[2] ?? 'Der Bergdoktor',
	type: 'all',
	audioDescription: false,
	subtitles: false,
	sort: 'relevance',
	page: 1
};

const variants: [string, Partial<SearchQuery>][] = [
	['all', {}],
	['series', { type: 'series' }],
	['videos', { type: 'video' }],
	['clips', { type: 'clip' }],
	['audio description', { audioDescription: true }],
	['subtitles', { subtitles: true }],
	['newest first', { sort: 'date' }],
	['page 2', { page: 2 }],
	['no search term', { q: '', type: 'video' }]
];
for (const [name, change] of variants) {
	const result = await catalog.search({ ...base, ...change });
	const first = result.items[0];
	console.log(
		`${name.padEnd(18)} total=${result.total} shown=${result.items.length} next=${result.nextPage} ` +
			`first=${first ? `${first.type}:${first.id}` : '-'}`
	);
}

const series = (await catalog.search({ ...base, type: 'series' })).items[0];
if (!series) throw new Error('No series found');
const detail = await catalog.series(series.id);
console.log(`\n${detail.series.title} (${detail.series.id})`);
for (const season of detail.seasons) {
	console.log(`  season ${season.number ?? '-'}: ${season.episodes.length} episodes`);
}

const episode = detail.seasons.at(-1)?.episodes[0];
if (!episode) throw new Error('Series has no episodes');
console.log(`\n${episode.title}`, { ...episode, description: episode.description.slice(0, 60) });
const streams = await catalog.streamOptions(episode.id);
console.log(streams);
