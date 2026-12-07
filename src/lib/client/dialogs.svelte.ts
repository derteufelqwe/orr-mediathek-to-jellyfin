/** Which download dialog is open. Any component can ask for one. */
import type { MediaItem } from '#lib/shared/types.ts';

export type SeriesScope =
	| { kind: 'all' }
	| { kind: 'seasons'; seasons: (number | null)[] }
	| { kind: 'picked'; episodeIds: string[] };

export type DialogRequest =
	| { kind: 'video'; item: MediaItem }
	| { kind: 'series'; seriesId: string; scope: SeriesScope; onqueued?: () => void };

class Dialogs {
	request = $state.raw<DialogRequest | null>(null);

	/** Opens the dialog that fits the item. */
	download(item: MediaItem): void {
		this.request =
			item.type === 'series'
				? { kind: 'series', seriesId: item.id, scope: { kind: 'all' } }
				: { kind: 'video', item };
	}

	series(seriesId: string, scope: SeriesScope, onqueued?: () => void): void {
		this.request = { kind: 'series', seriesId, scope, onqueued };
	}

	close(): void {
		this.request = null;
	}
}

export const dialogs = new Dialogs();
