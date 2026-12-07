/** Access to ARTE's public API. It needs no key. */
import { AppError } from '../../errors.ts';
import { REQUEST_HEADERS } from '../source.ts';

export const API_ORIGIN = 'https://api.arte.tv';
/** The German pages of the site */
export const PAGES = '/api/emac/v4/de/web';
const TIMEOUT_MS = 30_000;

export class ArteClient {
	readonly #fetch: typeof fetch;

	constructor(fetchImpl: typeof fetch = fetch) {
		this.#fetch = fetchImpl;
	}

	/** Takes a path or one of the API's own links, such as the one to a next page. */
	async getJson<T>(path: string): Promise<T> {
		const url = new URL(path, API_ORIGIN);
		if (url.origin !== API_ORIGIN) throw new AppError(`Unerwartete API-Adresse: ${url.host}`, 502);
		return (await (await this.#request(url)).json()) as T;
	}

	/** Loads a playlist, which is on one of ARTE's media servers. */
	async getText(address: string): Promise<string> {
		const url = new URL(address);
		if (url.protocol !== 'https:') throw new AppError('Unsichere Adresse einer Playlist.', 502);
		return (await this.#request(url)).text();
	}

	async #request(url: URL): Promise<Response> {
		let response: Response;
		try {
			response = await this.#fetch(url.href, {
				headers: REQUEST_HEADERS,
				signal: AbortSignal.timeout(TIMEOUT_MS)
			});
		} catch (error) {
			throw new AppError(`ARTE ist nicht erreichbar (${url.host}).`, 502, { cause: error });
		}
		if (response.status === 404) {
			throw new AppError('Diesen Titel gibt es bei ARTE nicht (mehr).', 404);
		}
		if (!response.ok) {
			throw new AppError(`ARTE antwortet mit Fehler ${response.status} (${url.host}).`, 502);
		}
		return response;
	}
}
