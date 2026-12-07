const MAX_ENTRIES = 50;

/** Small cache for slow requests. Concurrent calls for one key share the same load. */
export class TtlCache<T> {
	readonly #ttlMs: number;
	readonly #entries = new Map<string, { expires: number; value: Promise<T> }>();

	constructor(ttlMs: number) {
		this.#ttlMs = ttlMs;
	}

	get(key: string, load: () => Promise<T>): Promise<T> {
		const hit = this.#entries.get(key);
		if (hit && hit.expires > Date.now()) return hit.value;

		const value = load();
		this.#entries.delete(key);
		this.#entries.set(key, { expires: Date.now() + this.#ttlMs, value });
		// Failures are not cached. A load that took the key over meanwhile stays.
		value.catch(() => {
			if (this.#entries.get(key)?.value === value) this.#entries.delete(key);
		});

		const oldest = this.#entries.keys().next().value;
		if (this.#entries.size > MAX_ENTRIES && oldest !== undefined) this.#entries.delete(oldest);
		return value;
	}
}
