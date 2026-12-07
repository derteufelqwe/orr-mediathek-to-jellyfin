/** Composition root: builds the services from the environment, once per process. */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import {
	CLIPS_FOLDER,
	DATA_DIR,
	DOWNLOAD_CONNECTIONS,
	DOWNLOAD_DIR,
	FFMPEG_PATH,
	JELLYFIN_API_KEY,
	JELLYFIN_URL,
	MAX_PARALLEL_DOWNLOADS,
	MOVIES_FOLDER,
	SHOWS_FOLDER
} from '$app/env/private';
import type { LibraryFolders } from '../shared/types.ts';
import { Catalog } from './catalog.ts';
import { distinctFolders, required } from './config.ts';
import { resolveFfmpeg } from './download/ffmpeg-binary.ts';
import { DownloadQueue, type QueueState } from './download/queue.ts';
import { createRunner } from './download/runner.ts';
import { JsonStore } from './download/store.ts';
import { Jellyfin } from './jellyfin.ts';
import { Library } from './library.ts';
import { ArdSource } from './sources/ard/index.ts';
import { ArteSource } from './sources/arte/index.ts';
import { ZdfSource } from './sources/zdf/index.ts';

export interface App {
	catalog: Catalog;
	queue: DownloadQueue;
	jellyfin: Jellyfin;
	downloadDir: string;
	folders: LibraryFolders;
}

async function createApp(): Promise<App> {
	const downloadDir = path.resolve(required('DOWNLOAD_DIR')(DOWNLOAD_DIR));
	const dataDir = path.resolve(DATA_DIR);
	const folders = distinctFolders({
		movies: MOVIES_FOLDER,
		shows: SHOWS_FOLDER,
		clips: CLIPS_FOLDER
	});
	await mkdir(downloadDir, { recursive: true });
	await mkdir(dataDir, { recursive: true });

	const catalog = new Catalog([new ZdfSource(), new ArdSource(), new ArteSource()]);
	const library = new Library(path.join(dataDir, 'library.json'), downloadDir);
	await library.load();
	const jellyfin = new Jellyfin(JELLYFIN_URL, JELLYFIN_API_KEY);

	const queue = new DownloadQueue({
		library,
		store: new JsonStore<QueueState>(path.join(dataDir, 'queue.json')),
		maxParallel: MAX_PARALLEL_DOWNLOADS,
		// Jellyfin only shows new files after a scan
		onFinished: async () => {
			if (jellyfin.configured) await jellyfin.scanLibrary();
		},
		runner: createRunner({
			streams: (id) => catalog.streams(id),
			downloadDir,
			ffmpegPath: resolveFfmpeg(FFMPEG_PATH),
			connections: DOWNLOAD_CONNECTIONS
		})
	});
	await queue.load();

	// Emitted by adapter-node when the server is asked to stop
	process.once('sveltekit:shutdown', () => void queue.shutdown());

	return { catalog, queue, jellyfin, downloadDir, folders };
}

// Kept on globalThis so that reloading modules in development does not start a second queue
const holder = globalThis as typeof globalThis & { __mediathekApp?: Promise<App> };

export function getApp(): Promise<App> {
	holder.__mediathekApp ??= createApp();
	return holder.__mediathekApp;
}
