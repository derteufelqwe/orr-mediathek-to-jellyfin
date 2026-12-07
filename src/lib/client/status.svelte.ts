/** Jellyfin connection and disk space, refreshed now and then. */
import { DEFAULT_FOLDERS } from '#lib/shared/naming.ts';
import type { LibraryFolders, ServerStatus } from '#lib/shared/types.ts';
import { api } from './api.ts';

const INTERVAL_MS = 30_000;

class StatusStore {
	current = $state.raw<ServerStatus | null>(null);

	watch(): () => void {
		const load = async () => {
			// A failed refresh keeps the last known status
			this.current = await api.status().catch(() => this.current);
		};
		void load();
		const timer = setInterval(load, INTERVAL_MS);
		return () => clearInterval(timer);
	}

	get folders(): LibraryFolders {
		return this.current?.folders ?? DEFAULT_FOLDERS;
	}

	/** Shows a library path the way it will exist on the server. */
	fullPath(target: string): string {
		return this.current ? `${this.current.downloadDir.replaceAll('\\', '/')}/${target}` : target;
	}
}

export const status = new StatusStore();
