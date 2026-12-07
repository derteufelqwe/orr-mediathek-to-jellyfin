/** Search form and results. Kept outside the page so they survive navigation. */
import type { MediaItem, SearchSort, SearchType } from '#lib/shared/types.ts';
import { api } from './api.ts';

const DEBOUNCE_MS = 350;

class Search {
	q = $state('');
	type = $state<SearchType>('all');
	sort = $state<SearchSort>('relevance');
	audioDescription = $state(false);
	subtitles = $state(false);
	missingOnly = $state(false);
	layout = $state<'list' | 'grid'>('list');

	items = $state.raw<MediaItem[]>([]);
	total = $state(0);
	nextPage = $state<number | null>(null);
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
		this.#timer = setTimeout(() => void this.#load(1), delay);
	}

	typed(): void {
		this.changed(DEBOUNCE_MS);
	}

	loadMore(): void {
		if (this.nextPage && !this.loading) {
			this.loading = true;
			void this.#load(this.nextPage);
		}
	}

	#reset(): void {
		this.items = [];
		this.total = 0;
		this.nextPage = null;
		this.loading = false;
		this.error = '';
		this.answered = false;
	}

	async #load(page: number): Promise<void> {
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
					page
				},
				request.signal
			);
			const known = new Set(page === 1 ? [] : this.items.map((item) => item.id));
			const fresh = result.items.filter((item) => !known.has(item.id));
			this.items = page === 1 ? fresh : [...this.items, ...fresh];
			this.total = result.total;
			this.nextPage = result.nextPage;
			this.error = '';
			this.answered = true;
		} catch (error) {
			if (request.signal.aborted) return;
			if (page === 1) this.items = [];
			this.error = error instanceof Error ? error.message : String(error);
			this.answered = true;
		}
		if (this.#request === request) this.loading = false;
	}
}

export const search = new Search();
