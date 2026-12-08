import { getApp } from '#lib/server/app.ts';
import { diskSpace } from '#lib/server/disk.ts';
import { respond } from '#lib/server/respond.ts';
import type { ServerStatus } from '#lib/shared/types.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () =>
	respond(async (): Promise<ServerStatus> => {
		const { jellyfin, downloadDir, stagingDir, folders } = await getApp();
		return {
			jellyfin: { configured: jellyfin.configured, connected: await jellyfin.isConnected() },
			downloadDir,
			folders,
			...(await diskSpace(downloadDir)),
			staging: await diskSpace(stagingDir)
		};
	});
