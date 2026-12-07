/** Search form and results. Kept outside the page so they survive navigation. */
import { SOURCE_IDS, type SourceId } from '#lib/shared/sources.ts';
import type {
	MediaItem,
	SearchCursor,
	SearchResult,
	SearchSort,
	SearchType
} from '#lib/shared/types.ts';
import { api } from './api.ts';

const DEBOUNCE_MS = 350;

class Search {
	q = $state('');
	/** At least one */
	sources = $state<SourceId[]>([...SOURCE_IDS]);
	type = $state<SearchType>('all');
	sort = $state<SearchSort>('relevance');
	audioDescription = $state(false);
	subtitles = $state(false);
	missingOnly = $state(false);
	layout = $state<'list' | 'grid'>('list');

	items = $state.raw<MediaItem[]>([]);
	total = $state(0);
	next = $state.raw<SearchCursor | null>(null);
	skipped = $state.raw<SearchResult['skipped']>([]);
	failed = $state.raw<SearchResult['failed']>([]);
	loading = $state(false);
	error = $state('');
	/** True once there are results for the current search term */
	answered = $state(false);

	#timer: ReturnType<typeof setTimeout> | undefined;
	#request: AbortController | null = null;

	/** Call after any change of the form. Typing is debounced. */
	changed(delay = 0): void {
		clearTimeout(this.#timer);
		this.#request?.abort();
		if (!this.q.trim()) {
			this.#reset();
			return;
		}
		this.loading = true;
		this.#timer = setTimeout(() => void this.#load(null), delay);
	}

	typed(): void {
		this.changed(DEBOUNCE_MS);
	}

	loadMore(): void {
		if (this.next && !this.loading) {
			this.loading = true;
			void this.#load(this.next);
		}
	}

	#reset(): void {
		this.items = [];
		this.total = 0;
		this.next = null;
		this.skipped = [];
		this.failed = [];
		this.loading = false;
		this.error = '';
		this.answered = false;
	}

	async #load(cursor: SearchCursor | null): Promise<void> {
		const request = new AbortController();
		this.#request = request;
		try {
			const result = await api.search(
				{
					q: this.q.trim(),
					type: this.type,
					sort: this.sort,
					audioDescription: this.audioDescription,
					subtitles: this.subtitles,
					// Always in the same order, which is the order they take turns in
					sources: SOURCE_IDS.filter((id) => this.sources.includes(id)),
					cursor
				},
				request.signal
			);
			const known = new Set(cursor ? this.items.map((item) => item.id) : []);
			const fresh = result.items.filter((item) => !known.has(item.id));
			this.items = cursor ? [...this.items, ...fresh] : fresh;
			// Later pages only count the sources that still have more
			if (!cursor) this.total = result.total;
			this.next = result.next;
			this.skipped = result.skipped;
			this.failed = result.failed;
			this.error = '';
			this.answered = true;
		} catch (error) {
			if (request.signal.aborted) return;
			if (!cursor) {
				this.items = [];
				this.next = null;
			}
			this.error = error instanceof Error ? error.message : String(error);
			this.answered = true;
		}
		if (this.#request === request) this.loading = false;
	}
}

export const search = new Search();
