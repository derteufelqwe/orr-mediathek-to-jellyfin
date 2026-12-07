import { getApp } from '#lib/server/app.ts';
import { searchQuery } from '#lib/server/requests.ts';
import { respond } from '#lib/server/respond.ts';
import { EMPTY_SEARCH_RESULT, type SearchResult } from '#lib/shared/types.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) =>
	respond(async (): Promise<SearchResult> => {
		const query = searchQuery(url.searchParams);
		if (!query.q) return EMPTY_SEARCH_RESULT;
		return (await getApp()).catalog.search(query);
	});
