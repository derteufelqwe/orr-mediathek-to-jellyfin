/** What every kind of transfer needs: progress, retries, stall detection and writing to disk. */
import { createWriteStream } from 'node:fs';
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

export interface TransferOptions {
	connections: number;
	signal: AbortSignal;
	onProgress: (progress: TransferProgress) => void;
	fetchImpl?: typeof fetch;
}

const MAX_ATTEMPTS = 3;
const STALL_TIMEOUT_MS = 60_000;

/** How much of a download's progress the transfer takes; the rest is the merge */
export const TRANSFER_SHARE = 0.99;

export const transferFraction = (fraction: number): number => Math.min(TRANSFER_SHARE, fraction);

export const serverError = (status: number): AppError =>
	new AppError(`Der Server antwortet mit Fehler ${status}.`, 502);

export const cutOff = (): AppError => new AppError('Die Verbindung wurde vorzeitig beendet.', 502);

/** Aborts a request that stops delivering data. Call `touch` for every block received. */
export function stallGuard(signal: AbortSignal) {
	const stalled = new AbortController();
	const stall = () => stalled.abort(new AppError('Zeitüberschreitung beim Laden.', 502));
	let timer = setTimeout(stall, STALL_TIMEOUT_MS);
	return {
		signal: AbortSignal.any([signal, stalled.signal]),
		touch() {
			clearTimeout(timer);
			timer = setTimeout(stall, STALL_TIMEOUT_MS);
		},
		stop() {
			clearTimeout(timer);
		}
	};
}

/**
 * Repeats `attempt` until it succeeds, each time with its own stall guard. An attempt for
 * which `progressed` is true starts the count of failures over.
 */
export async function retrying<T>(
	signal: AbortSignal,
	attempt: (guard: ReturnType<typeof stallGuard>) => Promise<T>,
	progressed: () => boolean = () => false
): Promise<T> {
	let failures = 0;
	for (;;) {
		signal.throwIfAborted();
		const guard = stallGuard(signal);
		try {
			return await attempt(guard);
		} catch (error) {
			signal.throwIfAborted();
			failures = progressed() ? 1 : failures + 1;
			if (failures >= MAX_ATTEMPTS) {
				throw new AppError(`Download abgebrochen: ${errorMessage(error)}`, 502, { cause: error });
			}
		} finally {
			guard.stop();
		}
	}
}

/**
 * Runs the task for every entry, a few at a time. The first failure stops the others, and
 * the call only ends once all of them have let go of their files.
 */
export async function runAllOrAbort<T>(
	entries: readonly T[],
	concurrency: number,
	parent: AbortSignal,
	task: (entry: T, signal: AbortSignal) => Promise<void>
): Promise<void> {
	const failure = new AbortController();
	const signal = AbortSignal.any([parent, failure.signal]);
	const waiting = [...entries];
	const worker = async () => {
		for (let entry = waiting.shift(); entry !== undefined; entry = waiting.shift()) {
			await task(entry, signal);
		}
	};
	await Promise.allSettled(
		Array.from({ length: Math.max(1, concurrency) }, () =>
			worker().catch((error) => {
				failure.abort(error);
				throw error;
			})
		)
	);
	parent.throwIfAborted();
	if (failure.signal.aborted) throw failure.signal.reason;
}

/** Streams a response body into a file, telling how much arrives. */
export async function writeBody(
	body: ReadableStream<Uint8Array>,
	file: string,
	signal: AbortSignal,
	onData: (bytes: number) => void
): Promise<void> {
	const source = Readable.fromWeb(body as import('node:stream/web').ReadableStream);
	source.on('data', (data: Buffer) => onData(data.length));
	await pipeline(source, createWriteStream(file), { signal });
}

/** What a server says about a file without sending it. */
export async function headInfo(url: string, fetchImpl: typeof fetch, signal: AbortSignal) {
	const response = await fetchImpl(url, { method: 'HEAD', signal });
	if (!response.ok) throw serverError(response.status);
	return {
		size: Number(response.headers.get('content-length')) || null,
		acceptsRanges: response.headers.get('accept-ranges')?.toLowerCase() === 'bytes'
	};
}
