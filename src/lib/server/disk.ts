import { statfs } from 'node:fs/promises';

export async function diskSpace(directory: string) {
	const disk = await statfs(directory).catch(() => null);
	return {
		freeBytes: disk ? disk.bavail * disk.bsize : null,
		totalBytes: disk ? disk.blocks * disk.bsize : null
	};
}
