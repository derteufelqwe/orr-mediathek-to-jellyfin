/** Which download dialog is open. Any component can ask for one. */
import type { MediaItem } from '#lib/shared/types.ts';

export type SeriesScope =
	| { kind: 'all' }
	| { kind: 'seasons'; seasons: (number | null)[] }
	| { kind: 'picked'; episodeIds: string[] };

type DialogRequest =
	| { kind: 'video'; item: MediaItem }
	| { kind: 'series'; seriesId: string; scope: SeriesScope; onqueued: () => void };

class Dialogs {
	request = $state.raw<DialogRequest | null>(null);

	/** Opens the dialog that fits the item. */
	download(item: MediaItem): void {
		if (item.type === 'series') void this.series(item.id, { kind: 'all' });
		else this.request = { kind: 'video', item };
	}

	/** Resolves once episodes are queued; stays pending if the dialog is cancelled. */
	series(seriesId: string, scope: SeriesScope): Promise<void> {
		return new Promise((onqueued) => {
			this.request = { kind: 'series', seriesId, scope, onqueued };
		});
	}

	close(): void {
		this.request = null;
	}
}

export const dialogs = new Dialogs();
