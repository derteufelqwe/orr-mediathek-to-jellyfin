/** Search form and results. Kept outside the page so they survive navigation. */
import { errorMessage } from '#lib/shared/errors.ts';
import { SOURCE_IDS, type SourceId } from '#lib/shared/sources.ts';
import {
	EMPTY_SEARCH_RESULT,
	type SearchCursor,
	type SearchResult,
	type SearchSort,
	type SearchType
} from '#lib/shared/types.ts';
import { api } from './api.ts';

const DEBOUNCE_MS = 350;

interface Results extends SearchResult {
	error: string;
	/** True once there are results for the current search term */
	answered: boolean;
}

const NO_RESULTS: Results = { ...EMPTY_SEARCH_RESULT, error: '', answered: false };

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

	result = $state.raw<Results>(NO_RESULTS);
	loading = $state(false);

	#timer: ReturnType<typeof setTimeout> | undefined;
	#request: AbortController | null = null;

	/** Call after any change of the form. */
	changed(): void {
		this.#restart(0);
	}

	/** Like `changed`, but waits for a pause in typing. */
	typed(): void {
		this.#restart(DEBOUNCE_MS);
	}

	loadMore(): void {
		if (this.result.next && !this.loading) {
			this.loading = true;
			void this.#load(this.result.next);
		}
	}

	#restart(delay: number): void {
		clearTimeout(this.#timer);
		this.#request?.abort();
		this.loading = Boolean(this.q.trim());
		if (this.loading) this.#timer = setTimeout(() => void this.#load(null), delay);
		else this.result = NO_RESULTS;
	}

	/** Loads the first page, or with a cursor adds the next one. */
	async #load(cursor: SearchCursor | null): Promise<void> {
		const request = new AbortController();
		this.#request = request;
		try {
			const page = await api.search(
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
			const before = cursor ? this.result : NO_RESULTS;
			const known = new Set(before.items.map((item) => item.id));
			this.result = {
				...page,
				items: [...before.items, ...page.items.filter((item) => !known.has(item.id))],
				// Later pages only count the sources that still have more
				total: cursor ? before.total : page.total,
				error: '',
				answered: true
			};
		} catch (error) {
			if (request.signal.aborted) return;
			// A further page that fails keeps what is already there
			const before = cursor ? this.result : NO_RESULTS;
			this.result = { ...before, error: errorMessage(error), answered: true };
		}
		if (this.#request === request) this.loading = false;
	}
}

export const search = new Search();
