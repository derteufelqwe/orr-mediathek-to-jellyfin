import { getApp } from '#lib/server/app.ts';
import { diskSpace } from '#lib/server/disk.ts';
import { uploadRequest } from '#lib/server/requests.ts';
import { readJson, respond } from '#lib/server/respond.ts';
import { queueUpload } from '#lib/server/uploads.ts';
import type { RequestHandler } from './$types';

/** Announces files; their data follows once each has its place in the pipeline. */
export const POST: RequestHandler = ({ request }) =>
	respond(async () => {
		const body = uploadRequest(await readJson(request));
		const app = await getApp();
		const stagingSpace = async () => (await diskSpace(app.stagingDir)).freeBytes;
		return { ids: await queueUpload({ ...app, stagingSpace }, body) };
	});
