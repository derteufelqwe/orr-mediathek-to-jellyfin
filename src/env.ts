import { defineEnvVars } from '@sveltejs/kit/env';
import { folderName, integer, optional, optionalHttpUrl } from './lib/server/config.ts';
import { DEFAULT_FOLDERS } from './lib/shared/naming.ts';

export const variables = defineEnvVars({
	DOWNLOAD_DIR: {
		description: 'Library root that receives the movie, show and clip folders',
		// Checked at startup: requiring it here would also require it for `pnpm build`
		schema: optional()
	},
	MOVIES_FOLDER: {
		description: 'Folder for films inside DOWNLOAD_DIR',
		schema: folderName('MOVIES_FOLDER', DEFAULT_FOLDERS.movies)
	},
	SHOWS_FOLDER: {
		description: 'Folder for series inside DOWNLOAD_DIR',
		schema: folderName('SHOWS_FOLDER', DEFAULT_FOLDERS.shows)
	},
	CLIPS_FOLDER: {
		description: 'Folder for clips inside DOWNLOAD_DIR',
		schema: folderName('CLIPS_FOLDER', DEFAULT_FOLDERS.clips)
	},
	DATA_DIR: {
		description: 'Directory for the pipeline and download history',
		schema: optional('./data')
	},
	STAGING_DIR: {
		description: 'Fast disk for videos before they reach the library; empty is DATA_DIR/staging',
		schema: optional()
	},
	JELLYFIN_URL: {
		description: 'Address of the Jellyfin server (optional)',
		schema: optionalHttpUrl('JELLYFIN_URL')
	},
	JELLYFIN_API_KEY: {
		description: 'Jellyfin API key (optional)',
		schema: optional()
	},
	PIPELINE_PARALLEL_LIMIT: {
		description: 'Videos in the pipeline at the same time',
		schema: integer('PIPELINE_PARALLEL_LIMIT', 2, 1, 8)
	},
	DOWNLOAD_CONNECTIONS: {
		description: 'Parallel connections per download',
		schema: integer('DOWNLOAD_CONNECTIONS', 4, 1, 16)
	},
	FFMPEG_PATH: {
		description: 'ffmpeg executable; empty uses the one in .ffmpeg/, else the installed one',
		schema: optional()
	},
	FFPROBE_PATH: {
		description: 'ffprobe executable; empty uses the one beside ffmpeg, else the installed one',
		schema: optional()
	}
});
