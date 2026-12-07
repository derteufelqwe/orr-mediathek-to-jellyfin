/** Authenticated access to zdf.de and api.zdf.de. */
import { AppError } from '../../errors.ts';
import { SourceHttp } from '../http.ts';
import { MOVED_PERMANENTLY, type RawDocument } from './raw-types.ts';
import { TokenProvider } from './token.ts';

export const SITE_ORIGIN = 'https://www.zdf.de';
export const API_ORIGIN = 'https://api.zdf.de';

const MAX_REDIRECTS = 5;

/** `getText` loads public pages and playlists and sends no credentials. */
export class ZdfClient extends SourceHttp {
	readonly #token: TokenProvider;

	constructor(fetchImpl?: typeof fetch) {
		super({ name: 'ZDF', atName: 'bei ZDF', apiOrigin: API_ORIGIN }, fetchImpl);
		this.#token = new TokenProvider(() => this.getText(`${SITE_ORIGIN}/`));
	}

	/** Calls the API with the video token, which `apiUrl` keeps on ZDF's API host. */
	override async getJson<T>(path: string): Promise<T> {
		return (await this.#authenticated(this.apiUrl(path))) as T;
	}

	/** Runs a query against the API the website itself uses. */
	async graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
		const answer = (await this.#authenticated(this.apiUrl('/graphql'), {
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
	async #authenticated(url: URL, init: RequestInit = {}): Promise<unknown> {
		const send = async () =>
			this.send(url, {
				...init,
				headers: { ...init.headers, 'Api-Auth': `Bearer ${await this.#token.get()}` }
			});

		let response = await send();
		if (response.status === 401 || response.status === 403) {
			this.#token.invalidate();
			response = await send();
		}
		return this.checked(url, response).json();
	}
}
