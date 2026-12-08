/**
 * Where a video is kept on the fast disk until it is in the library. Each target has its own
 * folder, so a folder can be removed as a whole without touching other jobs.
 */
import { createHash } from 'node:crypto';
import path from 'node:path';
import { withoutExtension } from '../../shared/naming.ts';
import { removeDirectory } from '../download/work-files.ts';
import { resolveInside } from '../paths.ts';

/** File systems may ignore case, and processing may change the extension */
export const targetKey = (target: string): string => withoutExtension(target).toLowerCase();

const stagingFolder = (stagingDir: string, target: string): string =>
	path.join(stagingDir, createHash('sha256').update(targetKey(target)).digest('hex').slice(0, 20));

export function stagedFile(stagingDir: string, target: string): string {
	// Only for its check that the name cannot lead anywhere else
	resolveInside(stagingDir, target);
	return path.join(stagingFolder(stagingDir, target), path.posix.basename(target));
}

export const removeStaged = (stagingDir: string, target: string): Promise<void> =>
	removeDirectory(stagingFolder(stagingDir, target));
