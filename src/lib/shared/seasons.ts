import type { MediaItem, Season } from './types.ts';

/** Numbered seasons in order, then the episodes without one, newest first. */
export function groupSeasons(episodes: MediaItem[]): Season[] {
	const groups = new Map<number | null, MediaItem[]>();
	for (const episode of episodes) {
		const group = groups.get(episode.season);
		if (group) group.push(episode);
		else groups.set(episode.season, [episode]);
	}
	const aired = (item: MediaItem) => item.airedAt ?? '';
	return [...groups.entries()]
		.sort(([a], [b]) => (a ?? Number.MAX_SAFE_INTEGER) - (b ?? Number.MAX_SAFE_INTEGER))
		.map(([number, list]) => ({
			number,
			episodes: list.sort((a, b) =>
				number === null
					? aired(b).localeCompare(aired(a))
					: (a.episode ?? 0) - (b.episode ?? 0) || aired(a).localeCompare(aired(b))
			)
		}));
}

export const allEpisodes = (seasons: Season[]): MediaItem[] =>
	seasons.flatMap((season) => season.episodes);

/** Without the group of episodes that have no season number */
export const numberedSeasons = (seasons: Season[]): Season[] =>
	seasons.filter((season) => season.number !== null);
