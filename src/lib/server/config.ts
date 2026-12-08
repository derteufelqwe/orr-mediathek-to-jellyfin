/** Validators for the environment variables declared in `src/env.ts`. */
import path from 'node:path';
import { nameProblem } from '../shared/naming.ts';
import type { LibraryFolders } from '../shared/types.ts';

const clean = (value: string | undefined) => value?.trim() || null;

/** For settings the app cannot start without, but the build must not need */
export function requireValue(name: string, value: string | undefined): string {
	const result = clean(value);
	if (!result) throw new Error(`${name} must be set (see .env.example)`);
	return result;
}

export const optional =
	(fallback = '') =>
	(value: string | undefined): string =>
		clean(value) ?? fallback;

export const integer =
	(name: string, fallback: number, min: number, max: number) =>
	(value: string | undefined): number => {
		const text = clean(value);
		if (text === null) return fallback;
		const number = Number(text);
		if (!Number.isInteger(number) || number < min || number > max) {
			throw new Error(`${name} must be a whole number from ${min} to ${max}, not "${text}"`);
		}
		return number;
	};

/** A single folder inside the library root. */
export const folderName =
	(name: string, fallback: string) =>
	(value: string | undefined): string => {
		const result = clean(value) ?? fallback;
		if (nameProblem(result)) {
			throw new Error(`${name} must be a plain folder name, not "${result}"`);
		}
		return result;
	};

/** Each kind needs its own folder, also on file systems that ignore case. */
export function distinctFolders(folders: LibraryFolders): LibraryFolders {
	const names = Object.values(folders).map((folder) => folder.toLowerCase());
	if (new Set(names).size < names.length) {
		throw new Error('MOVIES_FOLDER, SHOWS_FOLDER and CLIPS_FOLDER must differ');
	}
	return folders;
}

/** Unfinished videos must stay out of Jellyfin's sight, and the library out of staging. */
export function separateDirectories(libraryDir: string, stagingDir: string): void {
	const inside = (child: string, parent: string) => {
		const relative = path.relative(parent, child);
		return relative.split(path.sep)[0] !== '..' && !path.isAbsolute(relative);
	};
	if (inside(stagingDir, libraryDir) || inside(libraryDir, stagingDir)) {
		throw new Error('STAGING_DIR and DOWNLOAD_DIR must not contain each other');
	}
}

export const optionalHttpUrl =
	(name: string) =>
	(value: string | undefined): string => {
		const text = clean(value);
		if (text === null) return '';
		if (!URL.canParse(text) || !/^https?:$/.test(new URL(text).protocol)) {
			throw new Error(`${name} must be a http(s) address, not "${text}"`);
		}
		return text;
	};
