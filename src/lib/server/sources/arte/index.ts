import type { ItemDetail, SearchTerms } from '../../../shared/types.ts';
import { noVideo } from '../../errors.ts';
import type { ResolvedStreams, Source, SourcePage } from '../source.ts';
import { ArteClient, PAGES } from './client.ts';
import { mapTeaser, seriesOf } from './mappers.ts';
import type { RawPage } from './raw-types.ts';
import { search } from './search.ts';
import { buildSeries } from './series.ts';
import { resolveStreams } from './streams.ts';

/** Ids of series, magazines and other collections; the rest are single videos */
const isCollection = (id: string) => id.startsWith('RC-');

export class ArteSource implements Source {
	readonly id = 'arte';
	readonly #client: ArteClient;

	constructor(client: ArteClient = new ArteClient()) {
		this.#client = client;
	}

	search(terms: SearchTerms, page: number | null): Promise<SourcePage> {
		return search(this.#client, terms, page ?? 1);
	}

	async detail(nativeId: string): Promise<ItemDetail> {
		if (isCollection(nativeId)) {
			return { kind: 'series', ...(await buildSeries(this.#client, nativeId)) };
		}

		const page = await this.#client.getJson<RawPage>(`${PAGES}/programs/${nativeId}`);
		const entry = (zone: string) =>
			page.zones
				?.find((found) => found.code?.startsWith(zone))
				?.content?.data?.find((teaser) => teaser.programId === nativeId);
		const own = entry('program_content');
		const item =
			own &&
			mapTeaser(own, {
				series: seriesOf(own.parentCollections),
				// Only the list of what plays next numbers the episode
				episode: entry('program_playNext')?.episodeInfo?.episode
			});
		if (!item) throw noVideo();
		return { kind: 'video', item };
	}

	async streams(nativeId: string): Promise<ResolvedStreams> {
		if (isCollection(nativeId)) throw noVideo();
		return resolveStreams(this.#client, nativeId);
	}
}
