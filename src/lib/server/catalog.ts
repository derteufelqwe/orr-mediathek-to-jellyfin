/** What the rest of the app knows about the Mediatheken: one interface over all sources. */
import { parseItemKey, unsupported, type SourceId } from '../shared/sources.ts';
import type {
	ItemDetail,
	MediaItem,
	SearchCursor,
	SearchQuery,
	SearchResult,
	SearchSort,
	SeriesDetail,
	StreamOptions
} from '../shared/types.ts';
import { headInfo } from './download/transfer.ts';
import { AppError, errorMessage } from './errors.ts';
import type { ResolvedStreams, Source } from './sources/source.ts';
import { TtlCache } from './ttl-cache.ts';

const DETAIL_TTL_MS = 10 * 60 * 1000;
const SIZE_TIMEOUT_MS = 10_000;

/**
 * Combines the result pages of several sources. By relevance they take turns; by date the
 * newest of the front entries goes first, and entries without a date keep their place.
 */
export function mergeResults(lists: MediaItem[][], sort: SearchSort): MediaItem[] {
	const queues = lists.map((list) => [...list]).filter((list) => list.length);
	const merged: MediaItem[] = [];
	const newness = (list: MediaItem[]) => list[0]?.airedAt ?? '9999';

	for (let turn = 0; queues.length;) {
		let index = turn % queues.length;
		if (sort === 'date') {
			index = 0;
			queues.forEach((list, candidate) => {
				if (newness(list) > newness(queues[index]!)) index = candidate;
			});
		}
		const queue = queues[index]!;
		merged.push(queue.shift()!);
		if (queue.length) turn = index + 1;
		else {
			queues.splice(index, 1);
			turn = index;
		}
	}
	return merged;
}

export class Catalog {
	readonly #sources: Map<SourceId, Source>;
	// Loading a series can take many requests, so the result is kept for a while
	readonly #details = new TtlCache<ItemDetail>(DETAIL_TTL_MS);

	constructor(sources: Source[]) {
		this.#sources = new Map(sources.map((source) => [source.id, source]));
	}

	/** Searches all wanted sources at once. One that fails does not take down the others. */
	async search(query: SearchQuery): Promise<SearchResult> {
		const { asked, skipped } = this.#askable(query);
		const answers = await Promise.allSettled(
			asked.map((source) => source.search(query, query.cursor?.[source.id] ?? null))
		);

		const lists: MediaItem[][] = [];
		const failed: SearchResult['failed'] = [];
		const next: SearchCursor = {};
		let total = 0;
		answers.forEach((answer, index) => {
			const id = asked[index]!.id;
			if (answer.status === 'rejected') {
				console.error(`Search at ${id} failed:`, answer.reason);
				failed.push({ source: id, message: errorMessage(answer.reason) });
				// "Mehr laden" tries the same page again
				if (query.cursor) next[id] = query.cursor[id];
				return;
			}
			lists.push(answer.value.items);
			total += answer.value.total;
			if (answer.value.nextPage !== null) next[id] = answer.value.nextPage;
		});

		if (failed.length && failed.length === asked.length) {
			throw new AppError(failed.map((failure) => failure.message).join(' '), 502);
		}
		return {
			items: mergeResults(lists, query.sort),
			total,
			next: Object.keys(next).length ? next : null,
			skipped,
			failed
		};
	}

	detail(key: string): Promise<ItemDetail> {
		const { source, nativeId } = this.#locate(key);
		return this.#details.get(key, () => source.detail(nativeId));
	}

	async video(key: string): Promise<MediaItem> {
		const detail = await this.detail(key);
		if (detail.kind !== 'video') throw new AppError('Das ist eine Serie, kein einzelnes Video.');
		return detail.item;
	}

	async series(key: string): Promise<SeriesDetail> {
		const detail = await this.detail(key);
		if (detail.kind !== 'series') throw new AppError('Das ist keine Serie.');
		return detail;
	}

	/** Always fetched fresh because stream addresses expire. */
	async streams(key: string): Promise<ResolvedStreams> {
		const { source, nativeId } = this.#locate(key);
		return source.streams(nativeId);
	}

	/** Stream options for the download dialog, including the size of direct files. */
	async streamOptions(key: string): Promise<StreamOptions> {
		const streams = await this.streams(key);
		const qualities = await Promise.all(
			streams.qualities.map(async ({ stream, ...option }) => ({
				...option,
				sizeBytes:
					stream.kind === 'file' ? await this.#contentLength(stream.urls.main) : option.sizeBytes
			}))
		);
		return {
			qualities,
			audioTracks: streams.audioTracks,
			originalAudio: streams.qualities.some(
				({ stream }) => stream.kind === 'hls' && stream.tracks.main?.language !== undefined
			),
			hasSubtitles: streams.captionsUrl !== null,
			durationSeconds: streams.durationSeconds
		};
	}

	/** The sources to send this search to, and why others are left out */
	#askable(query: SearchQuery) {
		const asked: Source[] = [];
		const skipped: SearchResult['skipped'] = [];
		for (const id of query.sources) {
			const source = this.#sources.get(id);
			if (!source) continue;
			const reason = unsupported(id, query);
			if (reason) skipped.push({ source: id, reason });
			// On later pages only the sources that have more are asked
			else if (!query.cursor || query.cursor[id] !== undefined) asked.push(source);
		}
		return { asked, skipped };
	}

	#locate(key: string): { source: Source; nativeId: string } {
		const parsed = parseItemKey(key);
		const source = parsed && this.#sources.get(parsed.source);
		if (!parsed || !source) throw new AppError('Diesen Titel gibt es nicht.', 404);
		return { source, nativeId: parsed.nativeId };
	}

	async #contentLength(url: string | undefined): Promise<number | null> {
		if (!url) return null;
		return headInfo(url, fetch, AbortSignal.timeout(SIZE_TIMEOUT_MS)).then(
			({ size }) => size,
			() => null
		);
	}
}
