/** Data saved before there was more than one source has bare ZDF ids. */
import { itemKey } from '../shared/sources.ts';
import type { MediaItem } from '../shared/types.ts';

export const upgradeId = (id: string): string => (id.includes(':') ? id : itemKey('zdf', id));

export function upgradeItem(item: MediaItem): MediaItem {
	if (item.source) return item;
	return {
		...item,
		id: upgradeId(item.id),
		seriesId: item.seriesId && upgradeId(item.seriesId),
		source: 'zdf',
		pageUrl: null
	};
}
