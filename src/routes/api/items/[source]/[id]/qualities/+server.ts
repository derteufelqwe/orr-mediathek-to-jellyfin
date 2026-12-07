import { getApp } from '#lib/server/app.ts';
import { itemIdFromParams } from '#lib/server/requests.ts';
import { respond } from '#lib/server/respond.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) =>
	respond(async () => (await getApp()).catalog.streamOptions(itemIdFromParams(params)));
