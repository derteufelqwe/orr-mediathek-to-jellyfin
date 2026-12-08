/**
 * Puts the pinned ffmpeg and ffprobe into .ffmpeg/. Runs after `pnpm install` and never fails it.
 * Only Windows has a build here: the Docker image brings its own.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
	FFMPEG_VERSION,
	projectFfmpeg,
	projectFfprobe
} from '../src/lib/server/download/ffmpeg-binary.ts';
import { errorMessage } from '../src/lib/server/errors.ts';

const NAME = `ffmpeg-${FFMPEG_VERSION}-essentials_build`;
const ARCHIVE = `https://github.com/GyanD/codexffmpeg/releases/download/${FFMPEG_VERSION}/${NAME}.zip`;
const SHA256 = 'fa7d4d7e795db0e2503f49f105f46ed5852386f0cfdd819899be3b65ebde24fc';

async function install(target: string): Promise<void> {
	console.log(`Downloading ffmpeg ${FFMPEG_VERSION} (about 90 MB) ...`);
	const response = await fetch(ARCHIVE);
	if (!response.ok) throw new Error(`${ARCHIVE} answered ${response.status}`);
	const archive = Buffer.from(await response.arrayBuffer());
	if (createHash('sha256').update(archive).digest('hex') !== SHA256) {
		throw new Error('The downloaded file does not have the expected checksum');
	}

	const directory = path.dirname(target);
	const zip = path.join(directory, `${NAME}.zip`);
	await mkdir(directory, { recursive: true });
	await writeFile(zip, archive);
	try {
		// Windows' own tar reads zip files; a tar from Git or MSYS does not
		const tar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
		const programs = ['ffmpeg', 'ffprobe'].map((program) => `${NAME}/bin/${program}.exe`);
		execFileSync(tar, ['-xf', zip, '--strip-components=2', ...programs], { cwd: directory });
	} finally {
		await rm(zip, { force: true });
	}
	console.log(`ffmpeg is ready: ${target}`);
}

const root = path.resolve(import.meta.dirname, '..');
const target = projectFfmpeg(root);
if (!process.env.FFMPEG_PATH && !(existsSync(target) && existsSync(projectFfprobe(root)))) {
	if (process.platform !== 'win32' || process.arch !== 'x64') {
		console.log(`Install ffmpeg ${FFMPEG_VERSION} yourself, or point FFMPEG_PATH to it.`);
	} else {
		await install(target).catch((error: unknown) => {
			console.warn(`Could not set up ffmpeg: ${errorMessage(error)}`);
			console.warn('Try again with: pnpm setup:ffmpeg');
		});
	}
}
