/** An error whose message is meant to be shown to the user. */
export class AppError extends Error {
	readonly status: number;

	constructor(message: string, status = 400, options?: ErrorOptions) {
		super(message, options);
		this.name = 'AppError';
		this.status = status;
	}
}

export { errorMessage } from '../shared/errors.ts';

/** For entries of a site that are no video */
export const noVideo = (): AppError => new AppError('Zu diesem Eintrag gibt es kein Video.', 404);

/** For videos without anything that can be downloaded */
export const noStream = (): AppError =>
	new AppError('Zu diesem Titel gibt es kein abspielbares Video.', 404);
