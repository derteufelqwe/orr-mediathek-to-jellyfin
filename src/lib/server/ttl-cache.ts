/** Small cache for slow requests. Concurrent calls for one key share the same load. */
export class TtlCache<T> {
	readonly #ttlMs: number;
	readonly #maxEntries: number;
	readonly #entries = new Map<string, { expires: number; value: Promise<T> }>();

	constructor(ttlMs: number, maxEntries = 50) {
		this.#ttlMs = ttlMs;
		this.#maxEntries = maxEntries;
	}

	get(key: string, load: () => Promise<T>): Promise<T> {
		const hit = this.#entries.get(key);
		if (hit && hit.expires > Date.now()) return hit.value;

		const value = load();
		this.#entries.delete(key);
		this.#entries.set(key, { expires: Date.now() + this.#ttlMs, value });
		// Failures are not cached
		value.catch(() => this.#entries.delete(key));

		const oldest = this.#entries.keys().next().value;
		if (this.#entries.size > this.#maxEntries && oldest !== undefined) this.#entries.delete(oldest);
		return value;
	}
}
