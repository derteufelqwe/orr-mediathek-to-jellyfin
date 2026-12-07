/**
 * Port of the reference tool's multi-connection download: the file is split into byte
 * ranges that are fetched in parallel. Progress is kept in a sidecar file so that a
 * paused or interrupted download continues where it stopped.
 */
import { open, readFile, rm, stat, writeFile, type FileHandle } from 'node:fs/promises';
import { AppError } from '../errors.ts';
import {
	cutOff,
	headInfo,
	retrying,
	runAllOrAbort,
	serverError,
	stallGuard,
	writeBody,
	type TransferOptions
} from './transfer.ts';
import { partStatePath } from './work-files.ts';

interface Chunk {
	start: number;
	end: number;
	done: number;
}

interface PartState {
	url: string;
	size: number;
	chunks: Chunk[];
}

const STATE_SAVE_INTERVAL_MS = 2000;

export async function downloadRanged(
	url: string,
	part: string,
	options: TransferOptions
): Promise<void> {
	const fetchImpl = options.fetchImpl ?? fetch;
	const guard = stallGuard(options.signal);
	const { size, acceptsRanges } = await headInfo(url, fetchImpl, guard.signal).finally(() =>
		guard.stop()
	);
	if (!size || !acceptsRanges) return downloadWhole(url, part, size, options);

	const state =
		(await loadState(part, url, size)) ?? (await createState(part, url, size, options.connections));
	const saveState = () => writeFile(partStatePath(part), JSON.stringify(state));
	const report = () => {
		const downloadedBytes = state.chunks.reduce((sum, chunk) => sum + chunk.done, 0);
		options.onProgress({
			downloadedBytes,
			totalBytes: size,
			fraction: downloadedBytes / size,
			resumable: true
		});
	};

	const file = await open(part, 'r+');
	const timer = setInterval(() => void saveState().catch(() => {}), STATE_SAVE_INTERVAL_MS);
	try {
		report();
		await runAllOrAbort(state.chunks, state.chunks.length, options.signal, (chunk, signal) =>
			downloadChunk(chunk, { url, file, signal, fetchImpl, report })
		);
	} catch (error) {
		await saveState().catch(() => {});
		throw error;
	} finally {
		clearInterval(timer);
		await file.close();
	}
	await rm(partStatePath(part), { force: true });
}

interface ChunkContext {
	url: string;
	file: FileHandle;
	signal: AbortSignal;
	fetchImpl: typeof fetch;
	report: () => void;
}

/** Fetches what is missing of one range; a broken connection continues where it was. */
async function downloadChunk(
	chunk: Chunk,
	{ url, file, signal, fetchImpl, report }: ChunkContext
): Promise<void> {
	const length = chunk.end - chunk.start + 1;
	if (chunk.done >= length) return;

	let before = chunk.done;
	await retrying(
		signal,
		async (guard) => {
			before = chunk.done;
			const response = await fetchImpl(url, {
				headers: { Range: `bytes=${chunk.start + chunk.done}-${chunk.end}` },
				signal: guard.signal
			});
			if (response.status !== 206 || !response.body) {
				await response.body?.cancel();
				throw new AppError('Der Server liefert den angeforderten Bereich nicht.', 502);
			}
			for await (const data of response.body) {
				guard.touch();
				const usable = data.subarray(0, length - chunk.done);
				await file.write(usable, 0, usable.length, chunk.start + chunk.done);
				chunk.done += usable.length;
				report();
			}
			if (chunk.done < length) throw cutOff();
		},
		() => chunk.done > before
	);
}

async function createState(
	part: string,
	url: string,
	size: number,
	connections: number
): Promise<PartState> {
	const count = Math.max(1, Math.min(connections, size));
	const length = Math.floor(size / count);
	const chunks = Array.from({ length: count }, (_, index) => ({
		start: index * length,
		end: index === count - 1 ? size - 1 : (index + 1) * length - 1,
		done: 0
	}));
	const file = await open(part, 'w');
	try {
		await file.truncate(size);
	} finally {
		await file.close();
	}
	return { url, size, chunks };
}

/** Returns the saved progress if it belongs to this very file and the part file is intact. */
async function loadState(part: string, url: string, size: number): Promise<PartState | null> {
	try {
		const state = JSON.parse(await readFile(partStatePath(part), 'utf8')) as PartState;
		const written = await stat(part);
		return state.url === url && state.size === size && written.size === size ? state : null;
	} catch {
		return null;
	}
}

/** For servers without range support. Cannot be resumed. */
async function downloadWhole(
	url: string,
	part: string,
	size: number | null,
	{ signal, onProgress, fetchImpl = fetch }: TransferOptions
): Promise<void> {
	const response = await fetchImpl(url, { signal });
	if (!response.ok || !response.body) throw serverError(response.status);

	let downloadedBytes = 0;
	await writeBody(response.body, part, signal, (bytes) => {
		downloadedBytes += bytes;
		onProgress({
			downloadedBytes,
			totalBytes: size,
			fraction: size ? downloadedBytes / size : 0,
			resumable: false
		});
	});
	if (size && downloadedBytes !== size) {
		throw new AppError('Die Datei wurde unvollständig geladen.', 502);
	}
}
