/** Which ffmpeg is used. `scripts/ffmpeg.ts` puts the pinned one into the project. */
import { existsSync } from 'node:fs';
import path from 'node:path';

export const FFMPEG_VERSION = '7.1';

export const projectFfmpeg = (root: string): string =>
	path.join(root, '.ffmpeg', FFMPEG_VERSION, 'ffmpeg.exe');

/** The configured one, else the project's own, else whatever is installed. */
export function resolveFfmpeg(configured: string, root = process.cwd()): string {
	// A relative path must keep working when ffmpeg is started in another directory
	if (configured) return /[\\/]/.test(configured) ? path.resolve(root, configured) : configured;
	const local = projectFfmpeg(root);
	return existsSync(local) ? local : 'ffmpeg';
}
