import path from 'node:path';
import { AppError } from './errors.ts';

const FORBIDDEN_IN_SEGMENT = /[<>:"\\|?*\p{Cc}]/u;

/**
 * Resolves a slash separated path inside `root`. Anything that could leave the
 * directory is rejected.
 */
export function resolveInside(root: string, relative: string): string {
	const segments = relative.split('/');
	const invalid = segments.some(
		(segment) =>
			!segment || segment === '.' || segment === '..' || FORBIDDEN_IN_SEGMENT.test(segment)
	);
	const base = path.resolve(root);
	const resolved = path.resolve(base, ...segments);
	if (invalid || !resolved.startsWith(base.endsWith(path.sep) ? base : base + path.sep)) {
		throw new AppError(`Ungültiger Zielpfad: ${relative}`);
	}
	return resolved;
}
