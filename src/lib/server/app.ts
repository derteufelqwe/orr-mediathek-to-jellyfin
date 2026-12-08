/** Composition root: builds the services from the environment, once per process. */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import {
	CLIPS_FOLDER,
	DATA_DIR,
	DOWNLOAD_CONNECTIONS,
	DOWNLOAD_DIR,
	FFMPEG_PATH,
	FFPROBE_PATH,
	JELLYFIN_API_KEY,
	JELLYFIN_URL,
	MOVIES_FOLDER,
	PIPELINE_PARALLEL_LIMIT,
	SHOWS_FOLDER,
	STAGING_DIR
} from '$app/env/private';
import type { LibraryFolders } from '../shared/types.ts';
import { Catalog } from './catalog.ts';
import { distinctFolders, requireValue, separateDirectories } from './config.ts';
import { resolveFfmpeg, resolveFfprobe } from './download/ffmpeg-binary.ts';
import { createRunner } from './download/runner.ts';
import { Jellyfin } from './jellyfin.ts';
import { JsonStore } from './json-store.ts';
import { Library } from './library.ts';
import { Pipeline, type PipelineState } from './pipeline/pipeline.ts';
import { Semaphore } from './pipeline/semaphore.ts';
import { UploadReceiver } from './pipeline/uploads.ts';
import { createSources } from './sources/index.ts';

export interface App {
	catalog: Catalog;
	pipeline: Pipeline;
	uploads: UploadReceiver;
	library: Library;
	jellyfin: Jellyfin;
	downloadDir: string;
	stagingDir: string;
	folders: LibraryFolders;
}

async function createApp(): Promise<App> {
	const downloadDir = path.resolve(requireValue('DOWNLOAD_DIR', DOWNLOAD_DIR));
	const dataDir = path.resolve(DATA_DIR);
	const stagingDir = path.resolve(STAGING_DIR || path.join(dataDir, 'staging'));
	separateDirectories(downloadDir, stagingDir);
	const folders = distinctFolders({
		movies: MOVIES_FOLDER,
		shows: SHOWS_FOLDER,
		clips: CLIPS_FOLDER
	});
	await mkdir(downloadDir, { recursive: true });
	await mkdir(dataDir, { recursive: true });
	await mkdir(stagingDir, { recursive: true });

	const catalog = new Catalog(createSources());
	const library = new Library(path.join(dataDir, 'library.json'), downloadDir);
	await library.load();
	const jellyfin = new Jellyfin(JELLYFIN_URL, JELLYFIN_API_KEY);

	const uploads = new UploadReceiver();
	const ffmpegPath = resolveFfmpeg(FFMPEG_PATH);
	const pipeline = new Pipeline({
		library,
		// The name from before there was a pipeline, so that saved jobs are found
		store: new JsonStore<PipelineState>(path.join(dataDir, 'queue.json')),
		parallelLimit: PIPELINE_PARALLEL_LIMIT,
		// Jellyfin only shows new files after a scan
		onFinished: async () => {
			if (jellyfin.configured) await jellyfin.scanLibrary();
		},
		runner: createRunner({
			streams: (id) => catalog.streams(id),
			libraryDir: downloadDir,
			stagingDir,
			ffmpegPath,
			ffprobePath: resolveFfprobe(FFPROBE_PATH, ffmpegPath),
			connections: DOWNLOAD_CONNECTIONS,
			uploads,
			transcoder: new Semaphore(1)
		})
	});
	await pipeline.load();

	// Emitted by adapter-node when the server is asked to stop
	process.once('sveltekit:shutdown', () => void pipeline.shutdown());

	return { catalog, pipeline, uploads, library, jellyfin, downloadDir, stagingDir, folders };
}

// Kept on globalThis so that reloading modules in development does not start a second pipeline
const holder = globalThis as typeof globalThis & { __mediathekApp?: Promise<App> };

export function getApp(): Promise<App> {
	holder.__mediathekApp ??= createApp();
	return holder.__mediathekApp;
}
