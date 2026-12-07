/** Access to ARTE's public API. It needs no key. */
import { SourceHttp } from '../http.ts';

/** The German pages of the site */
export const PAGES = '/api/emac/v4/de/web';

export class ArteClient extends SourceHttp {
	constructor(fetchImpl?: typeof fetch) {
		super({ name: 'ARTE', atName: 'bei ARTE', apiOrigin: 'https://api.arte.tv' }, fetchImpl);
	}
}
