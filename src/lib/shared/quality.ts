import type { QualityOption } from './types.ts';

/** Vague names some sites give their direct files, best first. */
const FILE_QUALITIES = ['uhd', 'fhd', 'hd', 'veryhigh', 'high', 'med', 'low'];

const parseResolution = (id: string) => {
	const match = /^(\d+)p(\d+)?$/.exec(id);
	return match ? { height: Number(match[1]), fps: Number(match[2] ?? 0) } : null;
};

/** Adaptive streams ("720p50"), then files with a known height, then named files. */
function rank(id: string): [group: number, order: number, fps: number] {
	const stream = parseResolution(id);
	if (stream) return [0, -stream.height, -stream.fps];
	const file = /^mp4-(\d+)p$/.exec(id);
	if (file) return [1, -Number(file[1]), 0];
	const named = FILE_QUALITIES.indexOf(id);
	return [2, named < 0 ? FILE_QUALITIES.length : named, 0];
}

/** Sorts the best option first. */
export function compareQuality(a: QualityOption, b: QualityOption): number {
	const left = rank(a.id);
	const right = rank(b.id);
	return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

/**
 * Picks the option for a wish: the exact id, otherwise the same resolution, otherwise the
 * closest one. A wish without a resolution ("best") gets the best option.
 */
export function selectQuality<T extends QualityOption>(options: readonly T[], wanted: string): T {
	const sorted = [...options].sort(compareQuality);
	const best = sorted[0];
	if (!best) throw new Error('Für diesen Titel gibt es keine herunterladbare Qualität.');
	const exact = sorted.find((option) => option.id === wanted);
	if (exact) return exact;
	const height = parseResolution(wanted)?.height;
	if (height === undefined) return best;
	// The sort is stable, so among equally close ones the better kind stays in front
	const distance = (option: T) =>
		option.height === null ? Infinity : Math.abs(option.height - height);
	return sorted.sort((a, b) => distance(a) - distance(b))[0] ?? best;
}

/**
 * Typical average bit rates of the sites' streams in bits per second. Real sizes are only
 * known per episode, so what is computed from these is an estimate.
 */
const BIT_RATES = { best: 5_300_000, '1080p': 5_300_000, '720p': 2_600_000, '360p': 560_000 };

/** What can be wished for all episodes of a series at once */
export type QualityPreference = keyof typeof BIT_RATES;

export const QUALITY_PREFERENCES = Object.keys(BIT_RATES) as QualityPreference[];

export const estimateBytes = (preference: QualityPreference, seconds: number): number =>
	(BIT_RATES[preference] / 8) * seconds;
