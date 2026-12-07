/**
 * Checks the sources against the live Mediatheken. Nothing is downloaded.
 * `pnpm smoke "Der Bergdoktor"`, `pnpm smoke --source ard "Babylon Berlin"`
 */
import { Catalog } from '../src/lib/server/catalog.ts';
import { ArdSource } from '../src/lib/server/sources/ard/index.ts';
import { ArteSource } from '../src/lib/server/sources/arte/index.ts';
import { ZdfSource } from '../src/lib/server/sources/zdf/index.ts';
import { SOURCE_IDS } from '../src/lib/shared/sources.ts';
import type { SearchQuery } from '../src/lib/shared/types.ts';

const args = process.argv.slice(2);
const flag = args.indexOf('--source');
const chosen = flag < 0 ? undefined : args.splice(flag, 2)[1];
const sources = SOURCE_IDS.filter((id) => !chosen || id === chosen);
if (!sources.length) throw new Error(`Unknown source: ${chosen}`);

const catalog = new Catalog([new ZdfSource(), new ArdSource(), new ArteSource()]);
const base: SearchQuery = {
	q: args[0] ?? 'Der Bergdoktor',
	type: 'all',
	audioDescription: false,
	subtitles: false,
	sort: 'relevance',
	sources,
	cursor: null
};

const variants: [string, Partial<SearchQuery>][] = [
	['all', {}],
	['series', { type: 'series' }],
	['videos', { type: 'video' }],
	['clips', { type: 'clip' }],
	['audio description', { audioDescription: true }],
	['subtitles', { subtitles: true }],
	['newest first', { sort: 'date' }]
];
for (const [name, change] of variants) {
	const result = await catalog.search({ ...base, ...change });
	const first = result.items[0];
	const notes = [...result.skipped, ...result.failed].map((note) => JSON.stringify(note));
	console.log(
		`${name.padEnd(18)} total=${result.total} shown=${result.items.length} ` +
			`next=${JSON.stringify(result.next)} first=${first ? `${first.type}:${first.title}` : '-'} ` +
			notes.join(' ')
	);
	if (name === 'all' && result.next) {
		const more = await catalog.search({ ...base, cursor: result.next });
		console.log(`${'page 2'.padEnd(18)} shown=${more.items.length}`);
	}
}

for (const source of sources) {
	const found = await catalog.search({ ...base, type: 'series', sources: [source] });
	const series = found.items[0];
	if (!series) {
		console.log(`\n${source}: no series found`);
		continue;
	}
	const detail = await catalog.detail(series.id);
	console.log(`\n${source}: ${series.title} (${series.id}) is a ${detail.kind}`);
	if (detail.kind !== 'series') continue;
	for (const season of detail.seasons) {
		console.log(`  season ${season.number ?? '-'}: ${season.episodes.length} episodes`);
	}

	const episode = detail.seasons.at(-1)?.episodes[0];
	if (!episode) continue;
	console.log({ ...episode, description: episode.description.slice(0, 60) });
	console.log(await catalog.streamOptions(episode.id));
}
