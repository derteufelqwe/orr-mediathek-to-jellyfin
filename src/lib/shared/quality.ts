import type { QualityOption } from './types.ts';

/** Names ZDF uses for direct files, best first. */
const FILE_QUALITIES = ['uhd', 'fhd', 'hd', 'veryhigh', 'high', 'med', 'low'];

const parseResolution = (id: string) => {
	const match = /^(\d+)p(\d+)?$/.exec(id);
	return match ? { height: Number(match[1]), fps: Number(match[2] ?? 0) } : null;
};

/** Sorts the best option first: real resolutions before ZDF's vaguer file names. */
export function compareQuality(a: QualityOption, b: QualityOption): number {
	const left = parseResolution(a.id);
	const right = parseResolution(b.id);
	if (left && right) return right.height - left.height || right.fps - left.fps;
	if (left || right) return left ? -1 : 1;
	const rank = (id: string) => {
		const index = FILE_QUALITIES.indexOf(id);
		return index < 0 ? FILE_QUALITIES.length : index;
	};
	return rank(a.id) - rank(b.id);
}

/**
 * Picks the option for a wish: the exact id, otherwise the same resolution,
 * otherwise the best one available.
 */
export function selectQuality<T extends QualityOption>(options: readonly T[], wanted: string): T {
	const sorted = [...options].sort(compareQuality);
	const best = sorted[0];
	if (!best) throw new Error('Für diesen Titel gibt es keine herunterladbare Qualität.');
	const exact = sorted.find((option) => option.id === wanted);
	if (exact) return exact;
	const height = parseResolution(wanted)?.height;
	return sorted.find((option) => height !== undefined && option.height === height) ?? best;
}
