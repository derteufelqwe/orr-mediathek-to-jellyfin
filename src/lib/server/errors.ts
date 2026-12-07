/** An error whose message is meant to be shown to the user. */
export class AppError extends Error {
	readonly status: number;

	constructor(message: string, status = 400, options?: ErrorOptions) {
		super(message, options);
		this.name = 'AppError';
		this.status = status;
	}
}

export const errorMessage = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);
