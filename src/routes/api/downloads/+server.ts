import { getApp } from '#lib/server/app.ts';
import { queueSeries, queueSingle } from '#lib/server/downloads.ts';
import { downloadRequest } from '#lib/server/requests.ts';
import { readJson, respond } from '#lib/server/respond.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ request }) =>
	respond(async () => {
		const body = downloadRequest(await readJson(request));
		const app = await getApp();
		const added =
			body.kind === 'single' ? await queueSingle(app, body) : await queueSeries(app, body);
		return { added };
	});
