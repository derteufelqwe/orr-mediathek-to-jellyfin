/** Access to the ARD Mediathek's public API. It needs no key. */
import { AppError } from '../../errors.ts';
import { REQUEST_HEADERS } from '../source.ts';

export const API_ORIGIN = 'https://api.ardmediathek.de';
const TIMEOUT_MS = 30_000;

export class ArdClient {
	readonly #fetch: typeof fetch;

	constructor(fetchImpl: typeof fetch = fetch) {
		this.#fetch = fetchImpl;
	}

	async getJson<T>(path: string): Promise<T> {
		const url = new URL(path, API_ORIGIN);
		if (url.origin !== API_ORIGIN) throw new AppError(`Unerwartete API-Adresse: ${url.host}`, 502);
		return (await (await this.#request(url)).json()) as T;
	}

	/** Loads a playlist, which can be on any of the broadcasters' servers. */
	async getText(url: string): Promise<string> {
		return (await this.#request(new URL(url))).text();
	}

	async #request(url: URL): Promise<Response> {
		let response: Response;
		try {
			response = await this.#fetch(url.href, {
				headers: REQUEST_HEADERS,
				signal: AbortSignal.timeout(TIMEOUT_MS)
			});
		} catch (error) {
			throw new AppError(`ARD ist nicht erreichbar (${url.host}).`, 502, { cause: error });
		}
		if (response.status === 404) {
			throw new AppError('Diesen Titel gibt es bei der ARD nicht (mehr).', 404);
		}
		if (!response.ok) {
			throw new AppError(`ARD antwortet mit Fehler ${response.status} (${url.host}).`, 502);
		}
		return response;
	}
}
