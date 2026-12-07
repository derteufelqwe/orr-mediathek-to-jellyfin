import { allEpisodes } from '../../../shared/seasons.ts';
import type { ItemDetail, MediaItem, SearchTerms } from '../../../shared/types.ts';
import { noVideo } from '../../errors.ts';
import { asFilm } from '../items.ts';
import type { ResolvedStreams, Source, SourcePage } from '../source.ts';
import { ZdfClient } from './client.ts';
import { episodeNumbers } from './graphql.ts';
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

	async detail(nativeId: string): Promise<ItemDetail> {
		const document = await this.#client.getDocument(nativeId);

		if (document.contentType !== 'brand') {
			const item = mapItem(document);
			if (!item) throw noVideo();
			return { kind: 'video', item: await this.#numbered(item, nativeId) };
		}

		const detail = await buildSeries(this.#client, nativeId, document);
		const film = isMovieBrandId(detail.series.id) ? allEpisodes(detail.seasons)[0] : undefined;
		return film ? { kind: 'video', item: asFilm(film) } : { kind: 'series', ...detail };
	}

	async streams(nativeId: string): Promise<ResolvedStreams> {
		return resolveStreams(this.#client, await this.#client.getDocument(nativeId));
	}

	/** Documents often lack the numbers that the downloaded file is named by. */
	async #numbered(item: MediaItem, nativeId: string): Promise<MediaItem> {
		if (item.type !== 'episode' || item.season !== null) return item;
		const numbers = await episodeNumbers(this.#client, nativeId).catch(() => null);
		return numbers ? { ...item, ...numbers } : item;
	}
}
