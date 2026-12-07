import { getApp } from '#lib/server/app.ts';
import { respond } from '#lib/server/respond.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = () =>
	respond(async () => (await getApp()).jellyfin.scanLibrary());
