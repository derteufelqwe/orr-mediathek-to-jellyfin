/**
 * The files this tab uploads. Each is sent once its job has a place in the pipeline, so the
 * tab has to stay open until then.
 */
import { UPLOAD_CHUNK_BYTES } from '#lib/shared/limits.ts';
import { rateMeter } from '#lib/shared/rate.ts';
import type { QueueSnapshot } from '#lib/shared/types.ts';
import { api, ApiError } from './api.ts';
import { toast } from './toast.svelte.ts';

const MAX_ATTEMPTS = 5;
const RETRY_DELAY_MS = 2000;
const REPORT_INTERVAL_MS = 250;

/** How far this tab is with sending one file */
export interface UploadProgress {
	sent: number;
	/** Null until measured, and while a failed part waits to be sent again */
	bytesPerSecond: number | null;
}

interface Entry {
	file: File;
	/** The job has appeared in the pipeline, so its absence means it was removed */
	seen: boolean;
	sending: boolean;
	/** Sent or given up; nothing more happens while the job stays active */
	settled: boolean;
}

class UploadStore {
	/** Every upload started in this tab, oldest first */
	ids = $state.raw<string[]>([]);
	/** Those whose file is still needed */
	holding = $state.raw<ReadonlySet<string>>(new Set());
	/** Of the files being sent right now */
	progress = $state.raw<ReadonlyMap<string, UploadProgress>>(new Map());

	readonly #entries = new Map<string, Entry>();

	/** `files` in the order of `ids`. Follow with `sync`. */
	add(ids: string[], files: File[]): void {
		ids.forEach((id, index) => {
			const file = files[index];
			if (file) this.#entries.set(id, { file, seen: false, sending: false, settled: false });
		});
		this.ids = [...this.ids, ...ids];
		this.holding = new Set(this.#entries.keys());
	}

	/** Call with every state of the pipeline. */
	sync(snapshot: QueueSnapshot): void {
		const jobs = new Map(snapshot.jobs.map((job) => [job.id, job]));
		for (const [id, entry] of this.#entries) {
			const job = jobs.get(id);
			if (!job) {
				if (entry.seen) this.#release(id);
				continue;
			}
			entry.seen = true;
			if (job.stage !== 'upload') this.#release(id);
			else if (job.state !== 'active') entry.settled = false;
			else if (!entry.sending && !entry.settled) void this.#send(id, entry);
		}
	}

	#release(id: string): void {
		this.#entries.delete(id);
		this.holding = new Set(this.#entries.keys());
		this.#report(id, null);
	}

	#report(id: string, progress: UploadProgress | null): void {
		const others = [...this.progress].filter(([other]) => other !== id);
		this.progress = new Map(progress ? [...others, [id, progress]] : others);
	}

	async #send(id: string, entry: Entry): Promise<void> {
		const { file } = entry;
		const wanted = () => this.#entries.get(id) === entry;
		entry.sending = true;
		let meter = rateMeter();
		let reported = 0;
		const report = (sent: number, always = false) => {
			const now = Date.now();
			if (!wanted() || (!always && now - reported < REPORT_INTERVAL_MS)) return;
			reported = now;
			this.#report(id, { sent, bytesPerSecond: meter(sent) });
		};
		try {
			let offset = 0;
			let failures = 0;
			report(offset, true);
			while (offset < file.size && wanted()) {
				try {
					const part = file.slice(offset, offset + UPLOAD_CHUNK_BYTES);
					const start = offset;
					const onSent = (bytes: number) => report(start + bytes);
					offset = (await api.uploadPart(id, start, part, onSent)).received;
					failures = 0;
					report(offset, true);
				} catch (error) {
					if (!wanted()) return;
					const tooLarge = error instanceof ApiError && error.status === 413;
					if (tooLarge || ++failures >= MAX_ATTEMPTS) throw error;
					meter = rateMeter();
					this.#report(id, { sent: offset, bytesPerSecond: null });
					await new Promise((resolve) => setTimeout(resolve, failures * RETRY_DELAY_MS));
				}
			}
		} catch (error) {
			this.#report(id, null);
			const reason = error instanceof Error ? error.message : String(error);
			toast.show(`Upload von „${file.name}“ fehlgeschlagen: ${reason}`);
		} finally {
			entry.sending = false;
			entry.settled = true;
		}
	}
}

export const uploads = new UploadStore();
