const WINDOW_MS = 1000;

/**
 * Bytes per second of a running download, measured over about a second at a time. Returns
 * null in between. The first call only sets the starting point, because a resumed download
 * begins with bytes that are already there.
 */
export function speedMeter(): (downloadedBytes: number) => number | null {
	let sample: { time: number; bytes: number } | null = null;
	return (bytes) => {
		const now = Date.now();
		if (!sample) {
			sample = { time: now, bytes };
			return null;
		}
		const elapsed = now - sample.time;
		if (elapsed < WINDOW_MS) return null;
		const speed = Math.round((Math.max(0, bytes - sample.bytes) * 1000) / elapsed);
		sample = { time: now, bytes };
		return speed;
	};
}
