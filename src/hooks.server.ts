import { building } from '$app/env';
import { json } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { getApp } from '#lib/server/app.ts';

/** Starts the download queue with the server instead of with the first request. */
export const init: ServerInit = async () => {
	if (!building) await getApp();
};

export const handle: Handle = ({ event, resolve }) => {
	const { request, url } = event;
	const changes = request.method !== 'GET' && request.method !== 'HEAD';
	// Other websites cannot send this content type without a CORS preflight, which is refused
	if (
		changes &&
		url.pathname.startsWith('/api/') &&
		!request.headers.get('content-type')?.startsWith('application/json')
	) {
		return json({ message: 'Content-Type muss application/json sein.' }, { status: 415 });
	}
	return resolve(event);
};
