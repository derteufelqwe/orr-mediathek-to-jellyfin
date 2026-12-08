import { getApp } from '#lib/server/app.ts';
import { reorderRequest } from '#lib/server/requests.ts';
import { readJson, respond } from '#lib/server/respond.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ request }) =>
	respond(async () => {
		const { from, to } = reorderRequest(await readJson(request));
		(await getApp()).pipeline.reorder(from, to);
	});
