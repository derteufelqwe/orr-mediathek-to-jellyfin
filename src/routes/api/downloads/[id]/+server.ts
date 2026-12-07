import { getApp } from '#lib/server/app.ts';
import { AppError } from '#lib/server/errors.ts';
import { readJson, respond } from '#lib/server/respond.ts';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = ({ params, request }) =>
	respond(async () => {
		const { action } = ((await readJson(request)) ?? {}) as { action?: unknown };
		const { queue } = await getApp();
		if (action === 'pause') queue.pause(params.id);
		else if (action === 'resume') queue.resume(params.id);
		else if (action === 'retry') queue.retry(params.id);
		else throw new AppError('Unbekannte Aktion.');
	});

export const DELETE: RequestHandler = ({ params }) =>
	respond(async () => (await getApp()).queue.remove(params.id));
