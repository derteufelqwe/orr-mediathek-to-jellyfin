/**
 * Receives uploaded files. A job that got its place in the pipeline waits here for the
 * browser, which sends the file in parts: a single request for a large file would run into
 * the time limit Node has for one request.
 */
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { stallGuard, type TransferProgress } from '../download/transfer.ts';
import { partPath } from '../download/work-files.ts';
import { AppError } from '../errors.ts';

/** How long a job waits for the next part before it gives up */
const IDLE_TIMEOUT_MS = 2 * 60 * 1000;

interface Session {
	file: string;
	size: number;
	/** Bytes of all complete parts */
	received: number;
	writing: boolean;
	signal: AbortSignal;
	onProgress: (progress: TransferProgress) => void;
	idle: NodeJS.Timeout | undefined;
	finish: (error?: unknown) => void;
}

/** Errors that sending the part again cannot fix */
function fatal(error: unknown): AppError | null {
	const { status, code } = (error ?? {}) as { status?: number; code?: string };
	if (status === 413) {
		return new AppError(
			'Der Server nimmt so große Datenpakete nicht an. Setze BODY_SIZE_LIMIT=16M.',
			413
		);
	}
	if (code === 'ENOSPC') return new AppError('Der Zwischenspeicher ist voll.', 507);
	return null;
}

export class UploadReceiver {
	readonly #sessions = new Map<string, Session>();
	readonly #idleTimeoutMs: number;

	constructor(idleTimeoutMs = IDLE_TIMEOUT_MS) {
		this.#idleTimeoutMs = idleTimeoutMs;
	}

	/** Resolves once the whole file of the job is at `file`. */
	receive(
		jobId: string,
		file: string,
		size: number,
		signal: AbortSignal,
		onProgress: (progress: TransferProgress) => void
	): Promise<void> {
		signal.throwIfAborted();
		return new Promise((resolve, reject) => {
			const session: Session = {
				file,
				size,
				received: 0,
				writing: false,
				signal,
				onProgress,
				idle: undefined,
				finish: (error) => {
					if (this.#sessions.get(jobId) !== session) return;
					this.#sessions.delete(jobId);
					clearTimeout(session.idle);
					signal.removeEventListener('abort', abort);
					if (error === undefined) return resolve();
					void rm(partPath(file), { force: true })
						.catch(() => {})
						.then(() => reject(error));
				}
			};
			const abort = () => session.finish(signal.reason);
			signal.addEventListener('abort', abort, { once: true });
			this.#sessions.set(jobId, session);
			this.#expect(session);
		});
	}

	/**
	 * Writes the part of the file that starts at `offset`. Returns how much has arrived, which
	 * is where the browser continues; a part that does not start there is not written.
	 */
	async write(
		jobId: string,
		offset: number,
		body: ReadableStream<Uint8Array> | null
	): Promise<number> {
		const session = this.#sessions.get(jobId);
		if (!session) throw new AppError('Für diesen Upload werden gerade keine Daten erwartet.', 409);
		if (session.writing) throw new AppError('Dieser Upload läuft schon.', 409);
		if (offset !== session.received || !body) return session.received;

		session.writing = true;
		clearTimeout(session.idle);
		try {
			session.received = await this.#store(session, body);
			if (session.received === session.size) {
				await rename(partPath(session.file), session.file);
				session.finish();
			}
			return session.received;
		} catch (error) {
			const reason = fatal(error);
			if (reason) session.finish(reason);
			throw reason ?? new AppError('Die Übertragung wurde unterbrochen.', 502, { cause: error });
		} finally {
			session.writing = false;
			if (this.#sessions.get(jobId) === session) this.#expect(session);
		}
	}

	async #store(session: Session, body: ReadableStream<Uint8Array>): Promise<number> {
		const part = partPath(session.file);
		await mkdir(path.dirname(part), { recursive: true });

		let received = session.received;
		const guard = stallGuard(session.signal);
		try {
			await pipeline(
				Readable.fromWeb(body as import('node:stream/web').ReadableStream),
				async function* (chunks: AsyncIterable<Buffer>) {
					for await (const chunk of chunks) {
						guard.touch();
						received += chunk.length;
						if (received > session.size) {
							throw new AppError('Die Datei ist größer als angekündigt.');
						}
						session.onProgress({
							downloadedBytes: received,
							totalBytes: session.size,
							fraction: received / session.size,
							resumable: false
						});
						yield chunk;
					}
				},
				// Writing at the offset replaces what a broken part left behind
				createWriteStream(part, { flags: session.received ? 'r+' : 'w', start: session.received }),
				{ signal: guard.signal }
			);
		} finally {
			guard.stop();
		}
		return received;
	}

	#expect(session: Session): void {
		clearTimeout(session.idle);
		session.idle = setTimeout(
			() => session.finish(new AppError('Der Browser sendet keine Daten mehr.', 408)),
			this.#idleTimeoutMs
		);
	}
}
