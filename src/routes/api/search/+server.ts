import { getApp } from '#lib/server/app.ts';
import { searchQuery } from '#lib/server/requests.ts';
import { respond } from '#lib/server/respond.ts';
import type { SearchResult } from '#lib/shared/types.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) =>
	respond(async (): Promise<SearchResult> => {
		const query = searchQuery(url.searchParams);
		if (!query.q) return { items: [], total: 0, next: null, skipped: [], failed: [] };
		return (await getApp()).catalog.search(query);
	});
