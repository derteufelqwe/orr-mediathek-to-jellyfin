/** The two things the app needs from Jellyfin: is it there, and rescan the libraries. */
import { AppError } from './errors.ts';
import { TtlCache } from './ttl-cache.ts';

const TIMEOUT_MS = 5000;
const STATUS_TTL_MS = 15_000;

export class Jellyfin {
	readonly #url: string;
	readonly #apiKey: string;
	readonly #fetch: typeof fetch;
	readonly #status = new TtlCache<boolean>(STATUS_TTL_MS);

	/** Empty strings if Jellyfin is not set up */
	constructor(url: string, apiKey: string, fetchImpl: typeof fetch = fetch) {
		this.#url = url;
		this.#apiKey = apiKey;
		this.#fetch = fetchImpl;
	}

	get configured(): boolean {
		return Boolean(this.#url && this.#apiKey);
	}

	isConnected(): Promise<boolean> {
		if (!this.configured) return Promise.resolve(false);
		return this.#status.get('status', async () => {
			try {
				// System/Info requires a valid key, so this checks both address and key
				return (await this.#request('System/Info', 'GET')).ok;
			} catch {
				return false;
			}
		});
	}

	async scanLibrary(): Promise<void> {
		if (!this.configured) {
			throw new AppError('Jellyfin ist nicht eingerichtet (JELLYFIN_URL, JELLYFIN_API_KEY).', 409);
		}
		let response: Response;
		try {
			response = await this.#request('Library/Refresh', 'POST');
		} catch (error) {
			throw new AppError('Jellyfin ist nicht erreichbar.', 502, { cause: error });
		}
		if (!response.ok) {
			throw new AppError(`Jellyfin antwortet mit Fehler ${response.status}.`, 502);
		}
	}

	#request(path: string, method: 'GET' | 'POST'): Promise<Response> {
		// Keeps a base path such as http://host/jellyfin
		const base = this.#url.endsWith('/') ? this.#url : `${this.#url}/`;
		return this.#fetch(new URL(path, base), {
			method,
			headers: { Authorization: `MediaBrowser Token="${this.#apiKey}"` },
			signal: AbortSignal.timeout(TIMEOUT_MS)
		});
	}
}
