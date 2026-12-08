import { resolve } from '$app/paths';
import { redirect } from '@sveltejs/kit';

/** The pipeline page used to be called "Downloads". */
export const load = () => {
	redirect(307, resolve('/pipeline'));
};
