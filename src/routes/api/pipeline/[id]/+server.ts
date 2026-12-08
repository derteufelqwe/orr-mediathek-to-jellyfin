import { getApp } from '#lib/server/app.ts';
import { jobAction } from '#lib/server/requests.ts';
import { readJson, respond } from '#lib/server/respond.ts';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = ({ params, request }) =>
	respond(async () => {
		const action = jobAction(await readJson(request));
		(await getApp()).pipeline[action](params.id);
	});

export const DELETE: RequestHandler = ({ params }) =>
	respond(async () => (await getApp()).pipeline.remove(params.id));
