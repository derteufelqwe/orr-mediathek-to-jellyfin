/** Authenticated access to zdf.de and api.zdf.de. */
import { AppError } from '../errors.ts';
import { MOVED_PERMANENTLY, type RawDocument } from './raw-types.ts';
import { TokenProvider } from './token.ts';

export const SITE_ORIGIN = 'https://www.zdf.de';
export const API_ORIGIN = 'https://api.zdf.de';

const HEADERS = {
	'User-Agent': 'Mozilla/5.0 (compatible; Mediathek-Loader/0.1)',
	'Accept-Language': 'de-DE,de;q=0.9'
};
const TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 5;

export type Fetch = typeof fetch;

export class ZdfClient {
	readonly #fetch: Fetch;
	readonly #token: TokenProvider;

	constructor(fetchImpl: Fetch = fetch) {
		this.#fetch = fetchImpl;
		this.#token = new TokenProvider(() => this.getText(`${SITE_ORIGIN}/`));
	}

	/** Loads a public page or playlist. No credentials are sent. */
	async getText(url: string): Promise<string> {
		const response = await this.#request(url, HEADERS);
		if (!response.ok) throw httpError(url, response.status);
		return response.text();
	}

	/** Calls the API with the video token, refreshing it once if it is rejected. */
	async getJson<T>(path: string): Promise<T> {
		const url = new URL(path, API_ORIGIN);
		// The token must never leave ZDF's API host
		if (url.origin !== API_ORIGIN) throw new AppError(`Unerwartete API-Adresse: ${url.host}`, 502);

		const send = async () =>
			this.#request(url.href, { ...HEADERS, 'Api-Auth': `Bearer ${await this.#token.get()}` });

		let response = await send();
		if (response.status === 401 || response.status === 403) {
			this.#token.invalidate();
			response = await send();
		}
		if (!response.ok) throw httpError(url.href, response.status);
		return (await response.json()) as T;
	}

	/** Fetches a content document, following ZDF's in-body redirects. */
	async getDocument(id: string): Promise<RawDocument> {
		let path = `/content/documents/${encodeURIComponent(id)}.json`;
		for (let hop = 0; hop < MAX_REDIRECTS; hop++) {
			const document = await this.getJson<RawDocument>(path);
			if (document.profile !== MOVED_PERMANENTLY) return document;
			if (!document.location) throw new AppError('ZDF leitet ohne Ziel weiter.', 502);
			path = document.location;
		}
		throw new AppError('Zu viele Weiterleitungen bei ZDF.', 502);
	}

	async #request(url: string, headers: Record<string, string>): Promise<Response> {
		try {
			return await this.#fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
		} catch (error) {
			throw new AppError(`ZDF ist nicht erreichbar (${new URL(url).host}).`, 502, {
				cause: error
			});
		}
	}
}

function httpError(url: string, status: number): AppError {
	if (status === 404) return new AppError('Diesen Titel gibt es bei ZDF nicht (mehr).', 404);
	return new AppError(`ZDF antwortet mit Fehler ${status} (${new URL(url).host}).`, 502);
}
