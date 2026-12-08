import { building } from '$app/env';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { getApp } from '#lib/server/app.ts';
import { errorResponse } from '#lib/server/respond.ts';

/** Starts the pipeline with the server instead of with the first request. */
export const init: ServerInit = async () => {
	if (!building) await getApp();
};

/**
 * Other websites cannot send these content types and headers without a CORS preflight,
 * which is refused.
 */
function fromOwnPage(request: Request, pathname: string): boolean {
	const type = request.headers.get('content-type');
	if (request.method === 'PUT' && pathname.startsWith('/api/uploads/')) {
		return type === 'application/octet-stream' && request.headers.has('x-mediathek-upload');
	}
	return Boolean(type?.startsWith('application/json'));
}

export const handle: Handle = ({ event, resolve }) => {
	const { request, url } = event;
	const changes = request.method !== 'GET' && request.method !== 'HEAD';
	if (changes && url.pathname.startsWith('/api/') && !fromOwnPage(request, url.pathname)) {
		return errorResponse('Content-Type muss application/json sein.', 415);
	}
	return resolve(event);
};
