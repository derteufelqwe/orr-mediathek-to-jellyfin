/** Typed access to this app's own API. */
import { splitItemKey } from '#lib/shared/sources.ts';
import type {
	DownloadRequest,
	ItemDetail,
	JobAction,
	SearchQuery,
	SearchResult,
	ServerStatus,
	StreamOptions
} from '#lib/shared/types.ts';

export class ApiError extends Error {
	readonly status: number;

	constructor(message: string, status: number) {
		super(message);
		this.name = 'ApiError';
		this.status = status;
	}
}

async function request<T>(path: string, init: RequestInit = {}, fetchImpl = fetch): Promise<T> {
	let response: Response;
	try {
		response = await fetchImpl(path, init);
	} catch (error) {
		if (init.signal?.aborted) throw error;
		throw new ApiError('Der Server ist nicht erreichbar.', 0);
	}
	const body: unknown = await response.json().catch(() => null);
	if (!response.ok) {
		const message = (body as { message?: string } | null)?.message;
		throw new ApiError(message ?? `Fehler ${response.status}`, response.status);
	}
	return body as T;
}

const send = <T = unknown>(method: 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown) =>
	request<T>(path, {
		method,
		headers: { 'Content-Type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});

const segment = encodeURIComponent;

/** "zdf:abc" is served at /api/items/zdf/abc */
const itemPath = (key: string) => {
	const { source, nativeId } = splitItemKey(key);
	return `/api/items/${segment(source)}/${segment(nativeId)}`;
};

export const api = {
	search(query: SearchQuery, signal?: AbortSignal) {
		const params = new URLSearchParams({
			q: query.q,
			type: query.type,
			sort: query.sort,
			src: query.sources.join(',')
		});
		if (query.cursor) {
			const pages = Object.entries(query.cursor).map(([source, page]) => `${source}:${page}`);
			params.set('cursor', pages.join(','));
		}
		if (query.audioDescription) params.set('ad', '1');
		if (query.subtitles) params.set('ut', '1');
		return request<SearchResult>(`/api/search?${params}`, { signal });
	},
	detail: (id: string, fetchImpl?: typeof fetch) =>
		request<ItemDetail>(itemPath(id), {}, fetchImpl),
	qualities: (id: string) => request<StreamOptions>(`${itemPath(id)}/qualities`),
	status: () => request<ServerStatus>('/api/status'),
	queueDownload: (body: DownloadRequest) => send<{ added: number }>('POST', '/api/downloads', body),
	jobAction: (id: string, action: JobAction) =>
		send('PATCH', `/api/downloads/${segment(id)}`, { action }),
	removeJob: (id: string) => send('DELETE', `/api/downloads/${segment(id)}`),
	reorder: (from: string, to: string) => send('POST', '/api/downloads/reorder', { from, to }),
	scanLibrary: () => send('POST', '/api/jellyfin/scan', {})
};
