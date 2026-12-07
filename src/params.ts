import { defineParams } from '@sveltejs/kit/params';
import { SOURCE_IDS } from '#lib/shared/sources.ts';

export const params = defineParams({
	source: (param) => SOURCE_IDS.find((id) => id === param)
});
