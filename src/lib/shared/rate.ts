const WINDOW_MS = 5000;
const MIN_SPAN_MS = 1000;

/**
 * Bytes per second over the last few seconds of a transfer, so that the number stays steady
 * although the bytes arrive in bursts. Returns null until there is about a second of data,
 * and starts over when the count goes down.
 */
export function rateMeter(now: () => number = Date.now): (bytes: number) => number | null {
	let samples: { time: number; bytes: number }[] = [];
	return (bytes) => {
		const time = now();
		if (bytes < (samples.at(-1)?.bytes ?? 0)) samples = [];
		samples.push({ time, bytes });
		// The oldest sample kept is the last one from before the window
		while (samples.length > 2 && time - samples[1]!.time >= WINDOW_MS) samples.shift();
		const first = samples[0]!;
		const span = time - first.time;
		return span < MIN_SPAN_MS ? null : Math.round(((bytes - first.bytes) * 1000) / span);
	};
}
