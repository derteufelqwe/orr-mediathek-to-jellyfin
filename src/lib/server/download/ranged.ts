/**
 * Port of the reference tool's multi-connection download: the file is split into byte
 * ranges that are fetched in parallel. Progress is kept in a sidecar file so that a
 * paused or interrupted download continues where it stopped.
 */
import { createWriteStream } from 'node:fs';
import { open, readFile, rm, stat, writeFile, type FileHandle } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { AppError, errorMessage } from '../errors.ts';

export interface TransferProgress {
	downloadedBytes: number;
	totalBytes: number | null;
	/** 0 to 1 */
	fraction: number;
	resumable: boolean;
}

export interface RangedOptions {
	connections: number;
	signal: AbortSignal;
	onProgress: (progress: TransferProgress) => void;
	fetchImpl?: typeof fetch;
	/** Attempts per range without receiving any data */
	maxAttempts?: number;
	stallTimeoutMs?: number;
}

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

export const partStatePath = (partPath: string): string => `${partPath}.json`;

export const DEFAULT_MAX_ATTEMPTS = 3;
export const DEFAULT_STALL_TIMEOUT_MS = 60_000;

/** Aborts a request that stops delivering data. Call `touch` for every block received. */
export function stallGuard(signal: AbortSignal, timeoutMs = DEFAULT_STALL_TIMEOUT_MS) {
	const stalled = new AbortController();
	const stall = () => stalled.abort(new Error('Zeitüberschreitung beim Laden.'));
	let timer = setTimeout(stall, timeoutMs);
	return {
		signal: AbortSignal.any([signal, stalled.signal]),
		touch() {
			clearTimeout(timer);
			timer = setTimeout(stall, timeoutMs);
		},
		stop() {
			clearTimeout(timer);
		}
	};
}

export async function downloadRanged(
	url: string,
	partPath: string,
	options: RangedOptions
): Promise<void> {
	const fetchImpl = options.fetchImpl ?? fetch;
	const head = await fetchImpl(url, { method: 'HEAD', signal: options.signal });
	if (!head.ok) throw new AppError(`Der Server antwortet mit Fehler ${head.status}.`, 502);

	const size = Number(head.headers.get('content-length')) || null;
	const acceptsRanges = head.headers.get('accept-ranges')?.toLowerCase() === 'bytes';
	if (!size || !acceptsRanges) return downloadWhole(url, partPath, size, options, fetchImpl);

	const state =
		(await loadState(partPath, url, size)) ?? (await createState(partPath, url, size, options));
	const saveState = () => writeFile(partStatePath(partPath), JSON.stringify(state));
	const report = () => {
		const downloadedBytes = state.chunks.reduce((sum, chunk) => sum + chunk.done, 0);
		options.onProgress({
			downloadedBytes,
			totalBytes: size,
			fraction: downloadedBytes / size,
			resumable: true
		});
	};

	// One failing range stops the others
	const failure = new AbortController();
	const signal = AbortSignal.any([options.signal, failure.signal]);
	const file = await open(partPath, 'r+');
	const timer = setInterval(() => void saveState().catch(() => {}), STATE_SAVE_INTERVAL_MS);
	try {
		report();
		const results = await Promise.allSettled(
			state.chunks.map((chunk) =>
				downloadChunk(url, file, chunk, { ...options, signal }, fetchImpl, report).catch(
					(error) => {
						failure.abort(error);
						throw error;
					}
				)
			)
		);
		options.signal.throwIfAborted();
		if (results.some((result) => result.status === 'rejected')) throw failure.signal.reason;
	} catch (error) {
		await saveState().catch(() => {});
		throw error;
	} finally {
		clearInterval(timer);
		await file.close();
	}
	await rm(partStatePath(partPath), { force: true });
}

async function downloadChunk(
	url: string,
	file: FileHandle,
	chunk: Chunk,
	options: RangedOptions,
	fetchImpl: typeof fetch,
	report: () => void
): Promise<void> {
	const length = chunk.end - chunk.start + 1;
	const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
	let failures = 0;

	while (chunk.done < length) {
		options.signal.throwIfAborted();
		const before = chunk.done;
		const guard = stallGuard(options.signal, options.stallTimeoutMs);
		try {
			const response = await fetchImpl(url, {
				headers: { Range: `bytes=${chunk.start + chunk.done}-${chunk.end}` },
				signal: guard.signal
			});
			if (response.status !== 206 || !response.body) {
				await response.body?.cancel();
				throw new Error('Der Server liefert den angeforderten Bereich nicht.');
			}
			for await (const data of response.body) {
				guard.touch();
				const usable = data.subarray(0, length - chunk.done);
				await file.write(usable, 0, usable.length, chunk.start + chunk.done);
				chunk.done += usable.length;
				report();
			}
			if (chunk.done < length) throw new Error('Die Verbindung wurde vorzeitig beendet.');
		} catch (error) {
			options.signal.throwIfAborted();
			failures = chunk.done > before ? 1 : failures + 1;
			if (failures >= maxAttempts) {
				throw new AppError(`Download abgebrochen: ${errorMessage(error)}`, 502, { cause: error });
			}
		} finally {
			guard.stop();
		}
	}
}

async function createState(
	partPath: string,
	url: string,
	size: number,
	{ connections }: RangedOptions
): Promise<PartState> {
	const count = Math.max(1, Math.min(connections, size));
	const length = Math.floor(size / count);
	const chunks = Array.from({ length: count }, (_, index) => ({
		start: index * length,
		end: index === count - 1 ? size - 1 : (index + 1) * length - 1,
		done: 0
	}));
	const file = await open(partPath, 'w');
	try {
		await file.truncate(size);
	} finally {
		await file.close();
	}
	return { url, size, chunks };
}

/** Returns the saved progress if it belongs to this very file and the part file is intact. */
async function loadState(partPath: string, url: string, size: number): Promise<PartState | null> {
	try {
		const state = JSON.parse(await readFile(partStatePath(partPath), 'utf8')) as PartState;
		const part = await stat(partPath);
		return state.url === url && state.size === size && part.size === size ? state : null;
	} catch {
		return null;
	}
}

/** For servers without range support. Cannot be resumed. */
async function downloadWhole(
	url: string,
	partPath: string,
	size: number | null,
	options: RangedOptions,
	fetchImpl: typeof fetch
): Promise<void> {
	const response = await fetchImpl(url, { signal: options.signal });
	if (!response.ok || !response.body) {
		throw new AppError(`Der Server antwortet mit Fehler ${response.status}.`, 502);
	}
	let downloadedBytes = 0;
	const source = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream);
	source.on('data', (data: Buffer) => {
		downloadedBytes += data.length;
		options.onProgress({
			downloadedBytes,
			totalBytes: size,
			fraction: size ? downloadedBytes / size : 0,
			resumable: false
		});
	});
	await pipeline(source, createWriteStream(partPath), { signal: options.signal });
	if (size && downloadedBytes !== size) {
		throw new AppError('Die Datei wurde unvollständig geladen.', 502);
	}
}
