/** Port of `extract_api_token` from the reference tool, plus caching. */
import { AppError } from '../../errors.ts';

const PATTERNS = [
	// Current Next.js payload, where the quotes are escaped inside the RSC stream
	/\\"videoToken\\":\{\\"apiToken\\":\\"([^"\\]+)(?:\\",\\"expiresAt\\":\\"([^"\\]+))?/,
	// The same object as ordinary JSON
	/"videoToken"\s*:\s*\{\s*"apiToken"\s*:\s*"([^"]+)"(?:\s*,\s*"expiresAt"\s*:\s*"([^"]+))?/,
	// Legacy pages
	/window\.zdfsite\.player\.apiToken\s*=\s*"([^"]+)"/
];

const FALLBACK_LIFETIME_MS = 10 * 60 * 1000;
const EXPIRY_MARGIN_MS = 60 * 1000;

export interface ApiToken {
	value: string;
	expiresAt: number | null;
}

export function extractApiToken(html: string): ApiToken | null {
	for (const pattern of PATTERNS) {
		const match = pattern.exec(html);
		if (match?.[1]) {
			const expiresAt = match[2] ? Date.parse(match[2]) : NaN;
			return { value: match[1], expiresAt: Number.isNaN(expiresAt) ? null : expiresAt };
		}
	}
	return null;
}

export class TokenProvider {
	readonly #loadPage: () => Promise<string>;
	#cached: { value: string; validUntil: number } | null = null;
	#pending: Promise<string> | null = null;

	constructor(loadPage: () => Promise<string>) {
		this.#loadPage = loadPage;
	}

	async get(): Promise<string> {
		if (this.#cached && Date.now() < this.#cached.validUntil) return this.#cached.value;
		// Concurrent callers share one page load
		this.#pending ??= this.#refresh().finally(() => (this.#pending = null));
		return this.#pending;
	}

	invalidate(): void {
		this.#cached = null;
	}

	async #refresh(): Promise<string> {
		const token = extractApiToken(await this.#loadPage());
		if (!token) throw new AppError('Die ZDF-Seite enthält keinen API-Schlüssel.', 502);
		const validUntil = token.expiresAt
			? token.expiresAt - EXPIRY_MARGIN_MS
			: Date.now() + FALLBACK_LIFETIME_MS;
		this.#cached = { value: token.value, validUntil };
		return token.value;
	}
}
