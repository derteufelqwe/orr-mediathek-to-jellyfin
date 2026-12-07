/** Authenticated access to zdf.de and api.zdf.de. */
import { AppError } from '../../errors.ts';
import { REQUEST_HEADERS as HEADERS } from '../source.ts';
import { MOVED_PERMANENTLY, type RawDocument } from './raw-types.ts';
import { TokenProvider } from './token.ts';

export const SITE_ORIGIN = 'https://www.zdf.de';
export const API_ORIGIN = 'https://api.zdf.de';

const TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 5;

export type Fetch = typeof fetch;

interface ApiRequest {
	method?: string;
	headers?: Record<string, string>;
	body?: string;
}

export class ZdfClient {
	readonly #fetch: Fetch;
	readonly #token: TokenProvider;

	constructor(fetchImpl: Fetch = fetch) {
		this.#fetch = fetchImpl;
		this.#token = new TokenProvider(() => this.getText(`${SITE_ORIGIN}/`));
	}

	/** Loads a public page or playlist. No credentials are sent. */
	async getText(url: string): Promise<string> {
		const response = await this.#request(url, { headers: HEADERS });
		if (!response.ok) throw httpError(url, response.status);
		return response.text();
	}

	/** Calls the API with the video token. */
	async getJson<T>(path: string): Promise<T> {
		const url = new URL(path, API_ORIGIN);
		// The token must never leave ZDF's API host
		if (url.origin !== API_ORIGIN) throw new AppError(`Unerwartete API-Adresse: ${url.host}`, 502);
		return (await this.#api(url)) as T;
	}

	/** Runs a query against the API the website itself uses. */
	async graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
		const answer = (await this.#api(new URL('/graphql', API_ORIGIN), {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ query, variables })
		})) as { data?: T | null; errors?: { message?: string }[] };
		if (!answer.data) {
			const reason = answer.errors?.[0]?.message ?? 'leere Antwort';
			throw new AppError(`ZDF antwortet mit Fehler: ${reason}`, 502);
		}
		return answer.data;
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

	/** An authenticated call, refreshing the token once if it is rejected. */
	async #api(url: URL, init: ApiRequest = {}): Promise<unknown> {
		const send = async () =>
			this.#request(url.href, {
				...init,
				headers: {
					...HEADERS,
					...init.headers,
					'Api-Auth': `Bearer ${await this.#token.get()}`
				}
			});

		let response = await send();
		if (response.status === 401 || response.status === 403) {
			this.#token.invalidate();
			response = await send();
		}
		if (!response.ok) throw httpError(url.href, response.status);
		return response.json();
	}

	async #request(url: string, init: ApiRequest): Promise<Response> {
		try {
			return await this.#fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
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
