/** Turns an upload announced by the browser into pipeline jobs. */
import { existsSync } from 'node:fs';
import { formatBytes } from '../shared/format.ts';
import { planUpload, replaceExtension, VIDEO_EXTENSIONS } from '../shared/naming.ts';
import type { JobSpec, LibraryFolders, UploadRequest } from '../shared/types.ts';
import { AppError } from './errors.ts';
import { resolveInside } from './paths.ts';
import type { Pipeline } from './pipeline/pipeline.ts';
import { targetKey } from './pipeline/staging.ts';

export interface UploadServices {
	pipeline: Pick<Pipeline, 'add'>;
	folders: LibraryFolders;
	downloadDir: string;
	/** Free bytes of the staging directory; null if unknown */
	stagingSpace: () => Promise<number | null>;
}

/** Returns the ids of the jobs, in the order of the files. */
export async function queueUpload(
	{ pipeline, folders, downloadDir, stagingSpace }: UploadServices,
	request: UploadRequest
): Promise<string[]> {
	const planned = planUpload(request, folders);
	if (new Set(planned.map(({ target }) => targetKey(target))).size < planned.length) {
		throw new AppError('Mehrere Dateien bekämen denselben Namen. Prüfe die Folgennummern.');
	}
	const free = await stagingSpace();
	for (const { file, target } of planned) {
		// Whatever its extension: Jellyfin would show both as the same title
		const present = VIDEO_EXTENSIONS.map((extension) => replaceExtension(target, extension)).find(
			(candidate) => existsSync(resolveInside(downloadDir, candidate))
		);
		if (present) throw new AppError(`Die Datei existiert bereits: ${present}`, 409);
		if (free !== null && file.size > free) {
			throw new AppError(
				`Zu wenig Platz im Zwischenspeicher: ${file.name} braucht ${formatBytes(file.size)}.`,
				507
			);
		}
	}

	const series = request.kind === 'series' ? request : null;
	const batch =
		series && planned.length > 1
			? { id: crypto.randomUUID(), label: `${series.seriesTitle}, Staffel ${series.season}` }
			: null;
	const jobs = planned.map(({ file, target, title }): JobSpec => ({
		batchId: batch?.id ?? null,
		source: { kind: 'upload', originalName: file.name, size: file.size },
		target,
		metadata: { title, year: request.kind === 'film' ? request.year : null, genre: '', plot: '' },
		series: series ? { title: series.seriesTitle, description: '', posterUrl: null } : null,
		overwrite: false
	}));
	return pipeline.add(jobs, batch);
}
