/**
 * Prepares the development Jellyfin: `pnpm dev:jellyfin`.
 *
 * Finishes the setup wizard, creates the libraries and an API key, and writes
 * `.env.development.local` so that `pnpm dev` uses this server. Running it again only
 * adds what is missing.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_FOLDERS } from '../src/lib/shared/naming.ts';

const port = process.env.JELLYFIN_PORT || '8096';
const baseUrl = `http://localhost:${port}`;
const login = { name: 'dev', password: 'dev' };
const apiKeyName = 'Mediathek-Loader';
const devDirectory = import.meta.dirname;
const envFile = path.join(devDirectory, '..', '.env.development.local');

const libraries = [
	{ name: 'Filme', collectionType: 'movies', folder: DEFAULT_FOLDERS.movies },
	{ name: 'Serien', collectionType: 'tvshows', folder: DEFAULT_FOLDERS.shows }
];

const CLIENT = 'MediaBrowser Client="dev-setup", Device="dev", DeviceId="dev-setup", Version="1"';
let token = '';

async function request(method: string, route: string, body?: unknown): Promise<Response> {
	const headers: Record<string, string> = {
		Authorization: token ? `${CLIENT}, Token="${token}"` : CLIENT
	};
	if (body !== undefined) headers['Content-Type'] = 'application/json';
	const response = await fetch(`${baseUrl}${route}`, {
		method,
		headers,
		body: body === undefined ? undefined : JSON.stringify(body),
		signal: AbortSignal.timeout(30_000)
	});
	if (!response.ok) {
		throw new Error(`${method} ${route} failed with ${response.status}: ${await response.text()}`);
	}
	return response;
}

async function get<T>(route: string): Promise<T> {
	return (await (await request('GET', route)).json()) as T;
}

/** Jellyfin answers with errors while it is still starting. */
async function untilReady<T>(task: () => Promise<T>): Promise<T> {
	const deadline = Date.now() + 120_000;
	for (;;) {
		try {
			return await task();
		} catch (error) {
			if (Date.now() > deadline) throw error;
			await new Promise((resolve) => setTimeout(resolve, 1000));
		}
	}
}

async function finishWizard() {
	await request('POST', '/Startup/Configuration', {
		UICulture: 'de',
		MetadataCountryCode: 'DE',
		PreferredMetadataLanguage: 'de'
	});
	// Reading the user creates it, only then it can be renamed
	await untilReady(() => request('GET', '/Startup/User'));
	await request('POST', '/Startup/User', { Name: login.name, Password: login.password });
	await request('POST', '/Startup/RemoteAccess', {
		EnableRemoteAccess: false,
		EnableAutomaticPortMapping: false
	});
	await request('POST', '/Startup/Complete');
}

async function addMissingLibraries() {
	const existing = await get<{ Name: string }[]>('/Library/VirtualFolders');
	for (const { name, collectionType, folder } of libraries) {
		if (existing.some((library) => library.Name === name)) continue;
		const query = new URLSearchParams({ name, collectionType, refreshLibrary: 'false' });
		// The same choices as on the real server, whose media folder is read-only
		await request('POST', `/Library/VirtualFolders?${query}`, {
			LibraryOptions: {
				Enabled: true,
				PathInfos: [{ Path: `/media/${folder}` }],
				PreferredMetadataLanguage: 'de',
				MetadataCountryCode: 'DE',
				EnableRealtimeMonitor: false,
				MetadataSavers: [],
				SaveLocalMetadata: false,
				EnableTrickplayImageExtraction: false,
				EnableChapterImageExtraction: false
			}
		});
		console.log(`Library "${name}" created`);
	}
}

async function apiKey(): Promise<string> {
	const find = async () => {
		const keys = await get<{ Items: { AppName: string; AccessToken: string }[] }>('/Auth/Keys');
		return keys.Items.find((key) => key.AppName === apiKeyName)?.AccessToken;
	};
	const existing = await find();
	if (existing) return existing;

	await request('POST', `/Auth/Keys?${new URLSearchParams({ app: apiKeyName })}`);
	const created = await find();
	if (!created) throw new Error('Jellyfin did not create the API key');
	return created;
}

for (const { folder } of libraries) {
	await mkdir(path.join(devDirectory, 'media', folder), { recursive: true });
}

console.log(`Waiting for Jellyfin on ${baseUrl} ...`);
const info = await untilReady(() =>
	get<{ StartupWizardCompleted: boolean }>('/System/Info/Public')
);
if (!info.StartupWizardCompleted) await untilReady(finishWizard);

const session = (await (
	await request('POST', '/Users/AuthenticateByName', { Username: login.name, Pw: login.password })
).json()) as { AccessToken: string };
token = session.AccessToken;

await addMissingLibraries();

await writeFile(
	envFile,
	`# Written by dev/setup-jellyfin.ts. Only \`pnpm dev\` reads this file, and it overrides .env.
JELLYFIN_URL=${baseUrl}
JELLYFIN_API_KEY=${await apiKey()}
DOWNLOAD_DIR=./dev/media
DATA_DIR=./dev/data
MOVIES_FOLDER=${DEFAULT_FOLDERS.movies}
SHOWS_FOLDER=${DEFAULT_FOLDERS.shows}
CLIPS_FOLDER=${DEFAULT_FOLDERS.clips}
`
);

console.log(`Jellyfin is ready: ${baseUrl} (user "${login.name}", password "${login.password}")`);
console.log('Now run: pnpm dev');
