/** Access to the ARD Mediathek's public API. It needs no key. */
import { SourceHttp } from '../http.ts';

export class ArdClient extends SourceHttp {
	constructor(fetchImpl?: typeof fetch) {
		super(
			{ name: 'ARD', atName: 'bei der ARD', apiOrigin: 'https://api.ardmediathek.de' },
			fetchImpl
		);
	}
}
