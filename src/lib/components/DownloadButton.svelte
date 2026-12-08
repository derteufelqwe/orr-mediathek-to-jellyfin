<script lang="ts">
	import { dialogs } from '#lib/client/dialogs.svelte.ts';
	import { pipeline } from '#lib/client/pipeline.svelte.ts';
	import type { MediaItem } from '#lib/shared/types.ts';
	import Icon from './Icon.svelte';

	let { item }: { item: MediaItem } = $props();
</script>

{#if pipeline.canDownload(item)}
	<button
		type="button"
		onclick={() => dialogs.download(item)}
		title="Herunterladen"
		aria-label="{item.title} herunterladen"
	>
		<Icon name="download" />
	</button>
{/if}

<style>
	button {
		display: grid;
		place-items: center;
		flex: none;
		width: 34px;
		height: 34px;
		padding: 0;
		color: var(--on-accent);
		background: var(--accent);
		border: 0;
		border-radius: 50%;
		cursor: pointer;
	}
</style>
