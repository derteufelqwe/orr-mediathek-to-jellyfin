<script lang="ts">
	import { seasonLabel } from '#lib/client/labels.ts';
	import type { Season } from '#lib/shared/types.ts';

	interface Props {
		seasons: Season[];
		selected: number | null;
		onselect: (season: number | null) => void;
	}

	let { seasons, selected, onselect }: Props = $props();

	let tabs = $state<HTMLDivElement>();

	// On narrow screens the tabs scroll sideways, so the open one is brought into view
	$effect(() => {
		const index = seasons.findIndex((entry) => entry.number === selected);
		const tab = tabs?.children[index] as HTMLElement | undefined;
		if (tabs && tab) {
			tabs.scrollLeft = tab.offsetLeft - (tabs.clientWidth - tab.offsetWidth) / 2;
		}
	});
</script>

<div class="chips tabs" role="tablist" aria-label="Staffel" bind:this={tabs}>
	{#each seasons as entry (entry.number)}
		<button
			type="button"
			role="tab"
			aria-selected={entry.number === selected}
			onclick={() => onselect(entry.number)}
		>
			{seasonLabel(entry.number)}
		</button>
	{/each}
</div>

<style>
	.tabs {
		position: relative;
		margin-bottom: 28px;
	}
	@media (max-width: 700px) {
		.tabs {
			flex-wrap: nowrap;
			overflow-x: auto;
			padding-bottom: 4px;
		}
		.tabs button {
			flex: none;
		}
	}
</style>
