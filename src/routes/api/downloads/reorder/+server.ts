import { getApp } from '#lib/server/app.ts';
import { AppError } from '#lib/server/errors.ts';
import { readJson, respond } from '#lib/server/respond.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ request }) =>
	respond(async () => {
		const { from, to } = ((await readJson(request)) ?? {}) as { from?: unknown; to?: unknown };
		if (typeof from !== 'string' || typeof to !== 'string') {
			throw new AppError('Ungültige Anfrage.');
		}
		(await getApp()).queue.reorder(from, to);
	});
