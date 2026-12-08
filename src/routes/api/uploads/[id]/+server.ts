import { getApp } from '#lib/server/app.ts';
import { uploadOffset } from '#lib/server/requests.ts';
import { respond } from '#lib/server/respond.ts';
import type { RequestHandler } from './$types';

/** One part of an announced file. Answers with where to continue. */
export const PUT: RequestHandler = ({ params, request, url }) =>
	respond(async () => {
		const offset = uploadOffset(url.searchParams.get('offset'));
		const { uploads } = await getApp();
		return { received: await uploads.write(params.id, offset, request.body) };
	});
