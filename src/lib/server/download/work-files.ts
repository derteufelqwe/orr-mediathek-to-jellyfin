/** Where an unfinished download keeps its data, next to the file it will become. */
import { rm } from 'node:fs/promises';
import path from 'node:path';

export const partPath = (file: string): string => `${file}.part`;

/** The progress of a part file that is downloaded in ranges */
export const partStatePath = (part: string): string => `${part}.json`;

export const segmentDirectory = (file: string): string =>
	path.join(path.dirname(file), `.${path.basename(file)}.segments`);

export const removeDirectory = (directory: string): Promise<void> =>
	rm(directory, { recursive: true, force: true, maxRetries: 3 });

export async function removeWorkFiles(file: string): Promise<void> {
	await rm(partPath(file), { force: true });
	await rm(partStatePath(partPath(file)), { force: true });
	await removeDirectory(segmentDirectory(file));
}
