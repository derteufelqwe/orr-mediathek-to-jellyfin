import { json } from '@sveltejs/kit';
import { AppError } from './errors.ts';

/** Runs an API handler and answers with its result or a readable error. */
export async function respond(work: () => unknown): Promise<Response> {
	try {
		return json((await work()) ?? { ok: true });
	} catch (error) {
		if (error instanceof AppError) {
			return json({ message: error.message }, { status: error.status });
		}
		console.error(error);
		return json({ message: 'Unerwarteter Fehler. Details stehen im Server-Log.' }, { status: 500 });
	}
}

export async function readJson(request: Request): Promise<unknown> {
	try {
		return await request.json();
	} catch {
		throw new AppError('Ungültige Anfrage: kein JSON');
	}
}
