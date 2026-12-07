<script lang="ts">
	import { formatDuration } from '#lib/shared/format.ts';
	import type { MediaItem } from '#lib/shared/types.ts';
	import SourceLogo from './SourceLogo.svelte';

	interface Props {
		item: MediaItem;
		showDuration?: boolean;
		showSource?: boolean;
	}

	let { item, showDuration = false, showSource = false }: Props = $props();

	let failedUrl = $state<string | null>(null);
</script>

<div class="thumb">
	{#if item.imageUrl && item.imageUrl !== failedUrl}
		<img
			src={item.imageUrl}
			alt=""
			loading="lazy"
			decoding="async"
			onerror={() => (failedUrl = item.imageUrl)}
		/>
	{/if}
	{#if showSource}
		<span class="source"><SourceLogo source={item.source} size={14} /></span>
	{/if}
	{#if showDuration && item.durationSeconds !== null}
		<span class="duration num">{formatDuration(item.durationSeconds)}</span>
	{/if}
</div>

<style>
	.thumb {
		position: relative;
		aspect-ratio: 16 / 9;
		overflow: hidden;
		border-radius: 6px;
		background: linear-gradient(150deg, var(--raised), var(--surface));
	}
	img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.source {
		position: absolute;
		top: 4px;
		left: 4px;
		display: flex;
	}
	.duration {
		position: absolute;
		right: 6px;
		bottom: 6px;
		padding: 0 6px;
		font-size: 12px;
		background: rgb(0 0 0 / 0.75);
		border-radius: 4px;
	}
</style>
