/** Which ffmpeg is used. `scripts/ffmpeg.ts` puts the pinned one into the project. */
import { existsSync } from 'node:fs';
import path from 'node:path';

export const FFMPEG_VERSION = '7.1';

export const projectFfmpeg = (root: string): string =>
	path.join(root, '.ffmpeg', FFMPEG_VERSION, 'ffmpeg.exe');

export const projectFfprobe = (root: string): string =>
	path.join(root, '.ffmpeg', FFMPEG_VERSION, 'ffprobe.exe');

/** The configured one, else the one beside ffmpeg, else whatever is installed. */
export function resolveFfprobe(configured: string, ffmpegPath: string, root = process.cwd()) {
	if (configured) return /[\\/]/.test(configured) ? path.resolve(root, configured) : configured;
	if (!/[\\/]/.test(ffmpegPath)) return 'ffprobe';
	const beside = path.join(path.dirname(ffmpegPath), `ffprobe${path.extname(ffmpegPath)}`);
	return existsSync(beside) ? beside : 'ffprobe';
}

/** The configured one, else the project's own, else whatever is installed. */
export function resolveFfmpeg(configured: string, root = process.cwd()): string {
	// A relative path must keep working when ffmpeg is started in another directory
	if (configured) return /[\\/]/.test(configured) ? path.resolve(root, configured) : configured;
	const local = projectFfmpeg(root);
	return existsSync(local) ? local : 'ffmpeg';
}
