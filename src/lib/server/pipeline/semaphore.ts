/** Lets only so many tasks run at once; the others wait their turn in order. */
export class Semaphore {
	#free: number;
	readonly #waiting: (() => void)[] = [];

	constructor(size: number) {
		this.#free = size;
	}

	/** Resolves to the function that gives the place back. */
	async acquire(signal: AbortSignal): Promise<() => void> {
		signal.throwIfAborted();
		if (this.#free > 0) this.#free--;
		else await this.#wait(signal);

		let released = false;
		return () => {
			if (released) return;
			released = true;
			// The place goes straight to the next one waiting
			const next = this.#waiting.shift();
			if (next) next();
			else this.#free++;
		};
	}

	#wait(signal: AbortSignal): Promise<void> {
		return new Promise((resolve, reject) => {
			const turn = () => {
				signal.removeEventListener('abort', leave);
				resolve();
			};
			const leave = () => {
				this.#waiting.splice(this.#waiting.indexOf(turn), 1);
				reject(signal.reason);
			};
			signal.addEventListener('abort', leave, { once: true });
			this.#waiting.push(turn);
		});
	}
}
