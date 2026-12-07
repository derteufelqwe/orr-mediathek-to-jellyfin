<script lang="ts">
	import { resolve } from '$app/paths';
	import { titleParams } from '#lib/shared/sources.ts';
	import { itemSubtitle } from '#lib/client/labels.ts';
	import type { MediaItem } from '#lib/shared/types.ts';
	import Availability from './Availability.svelte';
	import DownloadButton from './DownloadButton.svelte';
	import StatusBadge from './StatusBadge.svelte';
	import Thumbnail from './Thumbnail.svelte';

	let { items }: { items: MediaItem[] } = $props();
</script>

<div class="grid">
	{#each items as item (item.id)}
		{@const href = resolve('/titel/[source=source]/[id]', titleParams(item.id))}
		<article>
			<a {href} tabindex="-1" aria-hidden="true">
				<Thumbnail {item} showSource showDuration={item.type !== 'series'} />
			</a>
			<div class="action"><DownloadButton {item} /></div>
			<a class="title" {href}>{item.title}</a>
			<span class="sub">{itemSubtitle(item)}</span>
			{#if item.type !== 'series'}<Availability until={item.availableUntil} />{/if}
			<StatusBadge itemId={item.id} />
		</article>
	{/each}
</div>

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
		gap: 20px 16px;
	}
	article {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 5px;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.title {
		font-weight: 600;
		line-height: 1.3;
	}
	.sub {
		font-size: 13px;
		line-height: 1.3;
		color: var(--muted);
	}
	.action {
		position: absolute;
		top: 8px;
		right: 8px;
		opacity: 0;
	}
	article:hover .action,
	article:focus-within .action {
		opacity: 1;
	}
	@media (hover: none) {
		.action {
			opacity: 1;
		}
	}
</style>
