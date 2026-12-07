/** How the sources talk to their sites: headers, timeouts and readable errors. */
import { AppError } from '../errors.ts';

const TIMEOUT_MS = 30_000;

const HEADERS = {
	'User-Agent': 'Mozilla/5.0 (compatible; Mediathek-Loader/0.1)',
	'Accept-Language': 'de-DE,de;q=0.9'
};

interface Site {
	/** As error messages name it, e.g. "ARD" */
	name: string;
	/** "bei der ARD", for messages about missing titles */
	atName: string;
	/** The only origin API calls may go to */
	apiOrigin: string;
}

export class SourceHttp {
	readonly #site: Site;
	readonly #fetch: typeof fetch;

	constructor(site: Site, fetchImpl: typeof fetch = fetch) {
		this.#site = site;
		this.#fetch = fetchImpl;
	}

	/** Takes a path or one of the API's own links, such as the one to a next page. */
	async getJson<T>(path: string): Promise<T> {
		const url = this.apiUrl(path);
		return (await this.checked(url, await this.send(url)).json()) as T;
	}

	/** Loads a public page or playlist, which can be on any of the broadcaster's servers. */
	async getText(address: string): Promise<string> {
		const url = new URL(address);
		if (url.protocol !== 'https:') throw new AppError('Unsichere Adresse einer Playlist.', 502);
		return this.checked(url, await this.send(url)).text();
	}

	protected apiUrl(path: string): URL {
		const url = new URL(path, this.#site.apiOrigin);
		if (url.origin !== this.#site.apiOrigin) {
			throw new AppError(`Unerwartete API-Adresse: ${url.host}`, 502);
		}
		return url;
	}

	/** Sends a request. Error statuses are left to the caller, see `checked`. */
	protected async send(url: URL, init: RequestInit = {}): Promise<Response> {
		try {
			return await this.#fetch(url.href, {
				...init,
				headers: { ...HEADERS, ...init.headers },
				signal: AbortSignal.timeout(TIMEOUT_MS)
			});
		} catch (error) {
			throw new AppError(`${this.#site.name} ist nicht erreichbar (${url.host}).`, 502, {
				cause: error
			});
		}
	}

	protected checked(url: URL, response: Response): Response {
		if (response.ok) return response;
		if (response.status === 404) {
			throw new AppError(`Diesen Titel gibt es ${this.#site.atName} nicht (mehr).`, 404);
		}
		throw new AppError(
			`${this.#site.name} antwortet mit Fehler ${response.status} (${url.host}).`,
			502
		);
	}
}
