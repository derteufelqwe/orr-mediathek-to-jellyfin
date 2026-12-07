import { allEpisodes } from '../../../shared/seasons.ts';
import type { ItemDetail, SearchTerms } from '../../../shared/types.ts';
import { AppError, noVideo } from '../../errors.ts';
import { asFilm } from '../items.ts';
import type { ResolvedStreams, Source, SourcePage } from '../source.ts';
import { ArdClient } from './client.ts';
import { mapItemPage } from './mappers.ts';
import type { RawItemPage } from './raw-types.ts';
import { search } from './search.ts';
import { buildSeries } from './series.ts';
import { resolveStreams } from './streams.ts';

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
	async detail(nativeId: string): Promise<ItemDetail> {
		let page: RawItemPage;
		try {
			page = await this.#client.getJson<RawItemPage>(
				`/page-gateway/pages/ard/item/${nativeId}?devicetype=pc&embedded=true`
			);
		} catch (error) {
			if (error instanceof AppError && error.status === 404) return this.#show(nativeId);
			throw error;
		}
		const item = mapItemPage(page, nativeId);
		if (!item) throw noVideo();
		return { kind: 'video', item };
	}

	streams(nativeId: string): Promise<ResolvedStreams> {
		return resolveStreams(this.#client, nativeId);
	}

	async #show(nativeId: string): Promise<ItemDetail> {
		const { single, ...detail } = await buildSeries(this.#client, nativeId);
		const videos = allEpisodes(detail.seasons);
		const first = videos[0];
		if (!first) throw noVideo();
		// A film's page stands for its single video
		if (single && videos.length === 1) return { kind: 'video', item: asFilm(first) };
		return { kind: 'series', ...detail };
	}
}
