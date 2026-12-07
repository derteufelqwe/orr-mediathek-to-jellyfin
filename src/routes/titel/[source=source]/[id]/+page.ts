import { error } from '@sveltejs/kit';
import { api, ApiError } from '#lib/client/api.ts';
import { itemKey } from '#lib/shared/sources.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ params, fetch }) => {
	try {
		return { detail: await api.detail(itemKey(params.source, params.id), fetch) };
	} catch (cause) {
		if (cause instanceof ApiError) error(cause.status || 503, cause.message);
		throw cause;
	}
};
