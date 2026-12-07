import { statfs } from 'node:fs/promises';
import { getApp } from '#lib/server/app.ts';
import { respond } from '#lib/server/respond.ts';
import type { ServerStatus } from '#lib/shared/types.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () =>
	respond(async (): Promise<ServerStatus> => {
		const { jellyfin, downloadDir, folders } = await getApp();
		const disk = await statfs(downloadDir).catch(() => null);
		return {
			jellyfin: { configured: jellyfin.configured, connected: await jellyfin.isConnected() },
			downloadDir,
			folders,
			freeBytes: disk ? disk.bavail * disk.bsize : null,
			totalBytes: disk ? disk.blocks * disk.bsize : null
		};
	});
