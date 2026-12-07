/** Remembers what this app downloaded and whether those files still exist. */
import { existsSync } from 'node:fs';
import { JsonStore } from './download/store.ts';
import { upgradeId } from './migrate.ts';
import { resolveInside } from './paths.ts';

const CACHE_MS = 5000;

export class Library {
	readonly #store: JsonStore<Record<string, string>>;
	readonly #downloadDir: string;
	#files: Record<string, string> = {};
	#cache: { ids: string[]; until: number } | null = null;

	constructor(storeFile: string, downloadDir: string) {
		this.#store = new JsonStore(storeFile);
		this.#downloadDir = downloadDir;
	}

	async load(): Promise<void> {
		const saved = Object.entries((await this.#store.load()) ?? {});
		this.#files = Object.fromEntries(saved.map(([id, target]) => [upgradeId(id), target]));
		this.#cache = null;
	}

	record(itemId: string, target: string): Promise<void> {
		this.#files[itemId] = target;
		this.#cache = null;
		return this.#store.save(this.#files);
	}

	existingIds(): string[] {
		if (!this.#cache || Date.now() > this.#cache.until) {
			const ids = Object.entries(this.#files)
				.filter(([, target]) => existsSync(resolveInside(this.#downloadDir, target)))
				.map(([id]) => id);
			this.#cache = { ids, until: Date.now() + CACHE_MS };
		}
		return this.#cache.ids;
	}
}
