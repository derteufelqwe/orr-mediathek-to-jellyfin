/** What the rest of the app knows about the Mediathek. */
import type {
	ItemDetail,
	MediaItem,
	SearchQuery,
	SearchResult,
	SeriesDetail,
	StreamOptions
} from '../../shared/types.ts';
import { AppError } from '../errors.ts';
import { TtlCache } from '../ttl-cache.ts';
import type { Fetch, ZdfClient } from './client.ts';
import { isMovieBrandId, mapItem } from './mappers.ts';
import { search } from './search.ts';
import { buildSeries } from './series.ts';
import { resolveStreams, type ResolvedStreams } from './streams.ts';

const DETAIL_TTL_MS = 10 * 60 * 1000;

export class Catalog {
	readonly #client: ZdfClient;
	readonly #fetch: Fetch;
	// Series documents can be over 20 MB, so the mapped result is kept for a while
	readonly #details = new TtlCache<ItemDetail>(DETAIL_TTL_MS);

	constructor(client: ZdfClient, fetchImpl: Fetch = fetch) {
		this.#client = client;
		this.#fetch = fetchImpl;
	}

	search(query: SearchQuery): Promise<SearchResult> {
		return search(this.#client, query);
	}

	detail(id: string): Promise<ItemDetail> {
		return this.#details.get(id, () => this.#loadDetail(id));
	}

	async video(id: string): Promise<MediaItem> {
		const detail = await this.detail(id);
		if (detail.kind !== 'video') throw new AppError('Das ist eine Serie, kein einzelnes Video.');
		return detail.item;
	}

	async series(id: string): Promise<SeriesDetail> {
		const detail = await this.detail(id);
		if (detail.kind !== 'series') throw new AppError('Das ist keine Serie.');
		return detail;
	}

	/** Always fetched fresh because stream addresses expire. */
	async streams(id: string): Promise<ResolvedStreams> {
		return resolveStreams(this.#client, await this.#client.getDocument(id));
	}

	/** Stream options for the download dialog, including the size of direct files. */
	async streamOptions(id: string): Promise<StreamOptions> {
		const streams = await this.streams(id);
		const qualities = await Promise.all(
			streams.qualities.map(async ({ source, ...option }) => ({
				...option,
				sizeBytes:
					source.kind === 'file' ? await this.#contentLength(source.urls.main) : option.sizeBytes
			}))
		);
		return {
			qualities,
			audioTracks: streams.audioTracks,
			hasSubtitles: streams.captionsUrl !== null,
			durationSeconds: streams.durationSeconds
		};
	}

	async #loadDetail(id: string): Promise<ItemDetail> {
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

	async #contentLength(url: string | undefined): Promise<number | null> {
		if (!url) return null;
		try {
			const response = await this.#fetch(url, {
				method: 'HEAD',
				signal: AbortSignal.timeout(10_000)
			});
			return response.ok ? Number(response.headers.get('content-length')) || null : null;
		} catch {
			return null;
		}
	}
}
