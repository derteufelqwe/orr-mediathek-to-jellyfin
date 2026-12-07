import { json } from '@sveltejs/kit';
import { AppError } from './errors.ts';

export const errorResponse = (message: string, status: number): Response =>
	json({ message }, { status });

/** Runs an API handler and answers with its result or a readable error. */
export async function respond(work: () => unknown): Promise<Response> {
	try {
		return json((await work()) ?? { ok: true });
	} catch (error) {
		if (error instanceof AppError) return errorResponse(error.message, error.status);
		console.error(error);
		return errorResponse('Unerwarteter Fehler. Details stehen im Server-Log.', 500);
	}
}

export async function readJson(request: Request): Promise<unknown> {
	try {
		return await request.json();
	} catch {
		throw new AppError('Ungültige Anfrage: kein JSON');
	}
}
