import type { ItemDetail, SearchTerms } from '../../../shared/types.ts';
import { AppError } from '../../errors.ts';
import type { ResolvedStreams, Source, SourcePage } from '../source.ts';
import { ZdfClient } from './client.ts';
import { isMovieBrandId, mapItem } from './mappers.ts';
import { search } from './search.ts';
import { buildSeries } from './series.ts';
import { resolveStreams } from './streams.ts';

export class ZdfSource implements Source {
	readonly id = 'zdf';
	readonly #client: ZdfClient;

	constructor(client: ZdfClient = new ZdfClient()) {
		this.#client = client;
	}

	search(terms: SearchTerms, page: number | null): Promise<SourcePage> {
		return search(this.#client, terms, page ?? 1);
	}

	async detail(id: string): Promise<ItemDetail> {
		const document = await this.#client.getDocument(id);

		if (document.contentType !== 'brand') {
			const item = mapItem(document);
			if (!item) throw new AppError('Zu diesem Eintrag gibt es kein Video.', 404);
			return { kind: 'video', item };
		}

		const series = await buildSeries(this.#client, id, document);
		if (!series) throw new AppError('Diese Seite lässt sich nicht lesen.', 502);

		// A film's landing page stands for its single video
		if (isMovieBrandId(series.series.id)) {
			const film = series.seasons.flatMap((season) => season.episodes)[0];
			if (film) {
				return {
					kind: 'video',
					item: { ...film, type: 'film', seriesId: null, seriesTitle: null }
				};
			}
		}
		return { kind: 'series', ...series };
	}

	async streams(id: string): Promise<ResolvedStreams> {
		return resolveStreams(this.#client, await this.#client.getDocument(id));
	}
}
