import { errorMessage } from '#lib/shared/errors.ts';

const DURATION_MS = 3500;

class Toast {
	message = $state('');
	#timer: ReturnType<typeof setTimeout> | undefined;

	show(message: string): void {
		this.message = message;
		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => (this.message = ''), DURATION_MS);
	}

	/** Runs an action and shows its error, if any. */
	async guard(action: () => Promise<unknown>): Promise<void> {
		try {
			await action();
		} catch (error) {
			this.show(errorMessage(error));
		}
	}
}

export const toast = new Toast();
