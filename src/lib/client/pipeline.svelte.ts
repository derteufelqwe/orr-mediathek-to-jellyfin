/** The server's queue, mirrored through server-sent events. */
import { percent } from '#lib/shared/format.ts';
import type { Job, MediaItem, QueueSnapshot } from '#lib/shared/types.ts';
import { countState, isPending } from '#lib/shared/units.ts';
import { toast } from './toast.svelte.ts';

interface ItemStatus {
	tone: 'library' | 'active' | 'waiting' | 'failed';
	text: string;
}

class QueueStore {
	snapshot = $state.raw<QueueSnapshot>({ jobs: [], batches: [], library: [] });
	connected = $state(false);

	library = $derived(new Set(this.snapshot.library));
	#jobsByItem = $derived(new Map(this.snapshot.jobs.map((job) => [job.item.id, job])));
	pending = $derived(new Set(this.snapshot.jobs.filter(isPending).map((job) => job.item.id)));
	counts = $derived({
		active: countState(this.snapshot.jobs, 'active'),
		queued: countState(this.snapshot.jobs, 'queued')
	});

	canDownload(item: MediaItem): boolean {
		return item.type === 'series' || (!this.library.has(item.id) && !this.pending.has(item.id));
	}

	statusOf(itemId: string): ItemStatus | null {
		const job: Job | undefined = this.#jobsByItem.get(itemId);
		if (job?.state === 'active') {
			return { tone: 'active', text: `Wird geladen ${percent(job.progress)} %` };
		}
		if (job?.state === 'queued') return { tone: 'waiting', text: 'In Warteschlange' };
		if (job?.state === 'paused') return { tone: 'waiting', text: 'Pausiert' };
		if (this.library.has(itemId)) return { tone: 'library', text: '✓ In Jellyfin' };
		if (job?.state === 'failed') return { tone: 'failed', text: 'Download fehlgeschlagen' };
		return null;
	}

	/** Returns a function that closes the connection. */
	connect(): () => void {
		const events = new EventSource('/api/downloads/events');
		let first = true;
		events.onmessage = (event) => {
			const next = JSON.parse(event.data) as QueueSnapshot;
			if (!first) this.#announceFinished(next);
			first = false;
			this.snapshot = next;
			this.connected = true;
		};
		// EventSource reconnects on its own
		events.onerror = () => (this.connected = false);
		return () => events.close();
	}

	#announceFinished(next: QueueSnapshot): void {
		const running = new Set(
			this.snapshot.jobs.filter((job) => job.state === 'active').map((job) => job.id)
		);
		const done = next.jobs.find((job) => job.state === 'done' && running.has(job.id));
		if (done) toast.show(`„${done.item.title}“ ist fertig geladen`);
	}
}

export const queue = new QueueStore();
