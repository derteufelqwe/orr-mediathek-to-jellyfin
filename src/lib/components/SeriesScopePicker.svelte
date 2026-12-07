<!-- Which episodes of a series to download -->
<script lang="ts">
	import type { SvelteSet } from 'svelte/reactivity';
	import type { SeriesScope } from '#lib/client/dialogs.svelte.ts';
	import { episodeCount, seasonLabel } from '#lib/client/labels.ts';
	import { allEpisodes } from '#lib/shared/seasons.ts';
	import type { Season } from '#lib/shared/types.ts';

	interface Props {
		seasons: Season[];
		/** How many episodes were ticked on the series page; 0 hides that choice */
		pickedCount: number;
		kind: SeriesScope['kind'];
		/** The season numbers that are ticked; changed in place */
		chosen: SvelteSet<number | null>;
	}

	let { seasons, pickedCount, kind = $bindable(), chosen }: Props = $props();

	function toggle(number: number | null, checked: boolean) {
		if (checked) chosen.add(number);
		else chosen.delete(number);
		kind = 'seasons';
	}
</script>

<fieldset class="form-group">
	<legend>Umfang</legend>
	<div class="stack">
		<label class="check">
			<input type="radio" value="all" bind:group={kind} />
			Ganze Serie ({episodeCount(allEpisodes(seasons).length)})
		</label>
		<label class="check">
			<input type="radio" value="seasons" bind:group={kind} />Einzelne Staffeln
		</label>
		{#if kind === 'seasons'}
			<div class="seasons">
				{#each seasons as season (season.number)}
					<label class="check">
						<input
							type="checkbox"
							checked={chosen.has(season.number)}
							onchange={(event) => toggle(season.number, event.currentTarget.checked)}
						/>
						{seasonLabel(season.number)} ({season.episodes.length})
					</label>
				{/each}
			</div>
		{/if}
		{#if pickedCount}
			<label class="check">
				<input type="radio" value="picked" bind:group={kind} />
				Ausgewählte Folgen ({pickedCount})
			</label>
		{/if}
	</div>
</fieldset>

<style>
	.seasons {
		display: flex;
		flex-wrap: wrap;
		gap: 8px 20px;
		padding-left: 24px;
	}
</style>
