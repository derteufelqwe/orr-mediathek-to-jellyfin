<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import { dialogs } from '#lib/client/dialogs.svelte.ts';
	import { episodeCount, seasonLabel } from '#lib/client/labels.ts';
	import { pipeline } from '#lib/client/pipeline.svelte.ts';
	import { numberedSeasons } from '#lib/shared/seasons.ts';
	import type { SeriesDetail } from '#lib/shared/types.ts';
	import EpisodeRow from './EpisodeRow.svelte';
	import SeasonTabs from './SeasonTabs.svelte';
	import SelectionBar from './SelectionBar.svelte';

	let { detail }: { detail: SeriesDetail } = $props();

	// Follows the newest numbered season until another tab is chosen
	let season = $derived(numberedSeasons(detail.seasons).at(-1)?.number ?? null);

	const picked = new SvelteSet<string>();
	const episodes = $derived(
		detail.seasons.find((entry) => entry.number === season)?.episodes ?? []
	);
	const several = $derived(detail.seasons.length > 1);

	function pick(id: string, checked: boolean) {
		if (checked) picked.add(id);
		else picked.delete(id);
	}

	async function downloadPicked() {
		await dialogs.series(detail.series.id, { kind: 'picked', episodeIds: [...picked] });
		picked.clear();
	}
</script>

<section>
	{#if several}
		<SeasonTabs
			seasons={detail.seasons}
			selected={season}
			onselect={(number) => (season = number)}
		/>
	{/if}

	<div class="head">
		<h2>{several || season !== null ? seasonLabel(season) : 'Folgen'}</h2>
		<span class="muted num">{episodeCount(episodes.length)}</span>
		<!-- With a single season this would repeat "download the whole series" -->
		{#if several}
			<button
				type="button"
				class="btn pill"
				disabled={!episodes.some((episode) => pipeline.canDownload(episode))}
				onclick={() => dialogs.series(detail.series.id, { kind: 'seasons', seasons: [season] })}
			>
				{seasonLabel(season)} herunterladen
			</button>
		{/if}
	</div>

	<ul class="plain-list">
		{#each episodes as episode (episode.id)}
			<EpisodeRow
				{episode}
				picked={picked.has(episode.id)}
				onpick={(checked) => pick(episode.id, checked)}
			/>
		{/each}
	</ul>

	{#if picked.size}
		<SelectionBar
			selected={picked.size}
			onclear={() => picked.clear()}
			ondownload={downloadPicked}
		/>
	{/if}
</section>

<style>
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 14px;
		padding-bottom: 12px;
		border-bottom: 1px solid var(--line);
	}
	.head h2 {
		font-size: 24px;
	}
	.head button {
		margin-left: auto;
	}
	@media (max-width: 700px) {
		.head button {
			margin-left: 0;
		}
	}
</style>
