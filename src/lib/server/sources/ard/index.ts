import type { ItemDetail, SearchTerms } from '../../../shared/types.ts';
import { AppError } from '../../errors.ts';
import type { ResolvedStreams, Source, SourcePage } from '../source.ts';
import { ArdClient } from './client.ts';
import { mapItemPage } from './mappers.ts';
import type { RawItemPage } from './raw-types.ts';
import { search } from './search.ts';
import { buildSeries } from './series.ts';
import { resolveStreams } from './streams.ts';

const noVideo = () => new AppError('Zu diesem Eintrag gibt es kein Video.', 404);

export class ArdSource implements Source {
	readonly id = 'ard';
	readonly #client: ArdClient;

	constructor(client: ArdClient = new ArdClient()) {
		this.#client = client;
	}

	search(terms: SearchTerms, page: number | null): Promise<SourcePage> {
		return search(this.#client, terms, page ?? 0);
	}

	/** An id can be a video's or a show's; each has its own endpoint. */
	async detail(id: string): Promise<ItemDetail> {
		let page: RawItemPage;
		try {
			page = await this.#client.getJson<RawItemPage>(
				`/page-gateway/pages/ard/item/${id}?devicetype=pc&embedded=true`
			);
		} catch (error) {
			if (error instanceof AppError && error.status === 404) return this.#show(id);
			throw error;
		}
		const item = mapItemPage(page, id);
		if (!item) throw noVideo();
		return { kind: 'video', item };
	}

	streams(id: string): Promise<ResolvedStreams> {
		return resolveStreams(this.#client, id);
	}

	async #show(id: string): Promise<ItemDetail> {
		const { single, ...detail } = await buildSeries(this.#client, id);
		const videos = detail.seasons.flatMap((season) => season.episodes);
		const first = videos[0];
		if (!first) throw noVideo();
		// A film's page stands for its single video
		if (single && videos.length === 1) {
			return {
				kind: 'video',
				item: { ...first, type: 'film', seriesId: null, seriesTitle: null }
			};
		}
		return { kind: 'series', ...detail };
	}
}
