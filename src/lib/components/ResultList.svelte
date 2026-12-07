<script lang="ts">
	import { resolve } from '$app/paths';
	import { itemSubtitle } from '#lib/client/labels.ts';
	import { formatDate, formatDuration } from '#lib/shared/format.ts';
	import { SOURCES, titleParams } from '#lib/shared/sources.ts';
	import type { MediaItem } from '#lib/shared/types.ts';
	import Availability from './Availability.svelte';
	import DownloadButton from './DownloadButton.svelte';
	import StatusBadge from './StatusBadge.svelte';
	import Thumbnail from './Thumbnail.svelte';

	let { items }: { items: MediaItem[] } = $props();
</script>

<ul class="plain-list">
	{#each items as item (item.id)}
		{@const href = resolve('/titel/[source=source]/[id]', titleParams(item.id))}
		<li>
			<a class="image" {href} tabindex="-1" aria-hidden="true"><Thumbnail {item} showSource /></a>
			<div class="text">
				<a {href}><strong>{item.title}</strong></a>
				<div class="meta num">
					<!-- The logo on the picture is hidden from screen readers -->
					<span class="sr-only">{SOURCES[item.source].name}</span>
					<span>{itemSubtitle(item)}</span>
					{#if item.type !== 'series'}
						{#if item.channel}<span>{item.channel}</span>{/if}
						{#if item.durationSeconds !== null}
							<span>{formatDuration(item.durationSeconds)}</span>
						{/if}
						{#if item.airedAt}<span>Gesendet am {formatDate(item.airedAt)}</span>{/if}
					{/if}
				</div>
				<StatusBadge itemId={item.id} />
			</div>
			<div class="until">
				{#if item.type !== 'series'}<Availability until={item.availableUntil} />{/if}
			</div>
			<div class="action"><DownloadButton {item} /></div>
		</li>
	{/each}
</ul>

<style>
	ul {
		border-top: 1px solid var(--line);
	}
	li {
		display: grid;
		grid-template-columns: 128px minmax(0, 1fr) 160px 36px;
		gap: 16px;
		align-items: center;
		padding: 10px 0;
		border-bottom: 1px solid var(--line);
	}
	.text {
		overflow-wrap: anywhere;
	}
	@media (max-width: 600px) {
		li {
			grid-template-columns: 88px minmax(0, 1fr) 36px;
			gap: 12px;
		}
		.image {
			grid-row: span 2;
			align-self: start;
		}
		.until {
			grid-column: 2;
			grid-row: 2;
		}
		.action {
			grid-column: 3;
			grid-row: 1;
		}
	}
</style>
