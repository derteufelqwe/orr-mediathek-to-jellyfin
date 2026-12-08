<script lang="ts">
	import { resolve } from '$app/paths';
	import { pipeline } from '#lib/client/pipeline.svelte.ts';
	import { formatDate } from '#lib/shared/format.ts';
	import { titleParams } from '#lib/shared/sources.ts';
	import type { MediaItem } from '#lib/shared/types.ts';
	import Availability from './Availability.svelte';
	import DownloadButton from './DownloadButton.svelte';
	import Flags from './Flags.svelte';
	import StatusBadge from './StatusBadge.svelte';
	import Thumbnail from './Thumbnail.svelte';

	interface Props {
		episode: MediaItem;
		picked: boolean;
		onpick: (picked: boolean) => void;
	}

	let { episode, picked, onpick }: Props = $props();
</script>

<li>
	<input
		type="checkbox"
		checked={picked}
		disabled={!pipeline.canDownload(episode)}
		onchange={(event) => onpick(event.currentTarget.checked)}
		aria-label="{episode.title} auswählen"
	/>
	<a
		href={resolve('/titel/[source=source]/[id]', titleParams(episode.id))}
		tabindex="-1"
		aria-hidden="true"
	>
		<Thumbnail item={episode} showDuration />
	</a>
	<div class="text">
		<h3>
			<a href={resolve('/titel/[source=source]/[id]', titleParams(episode.id))}>{episode.title}</a>
		</h3>
		<div class="meta facts num">
			{#if episode.episode !== null}<span>Folge {episode.episode}</span>{/if}
			{#if episode.airedAt}<span>{formatDate(episode.airedAt)}</span>{/if}
			<Flags item={episode} />
		</div>
		{#if episode.description}<p class="description">{episode.description}</p>{/if}
		<div class="until"><Availability until={episode.availableUntil} /></div>
		<StatusBadge itemId={episode.id} />
	</div>
	<div class="action"><DownloadButton item={episode} /></div>
</li>

<style>
	li {
		display: grid;
		grid-template-columns: 20px 260px minmax(0, 1fr) 36px;
		gap: 18px;
		align-items: start;
		padding: 18px 0;
		border-bottom: 1px solid var(--line);
	}
	input,
	.action {
		align-self: center;
	}
	.text {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 6px;
		overflow-wrap: anywhere;
	}
	h3 {
		font-size: 18px;
	}
	h3 a:hover {
		text-decoration: underline;
	}
	.facts {
		align-items: center;
	}
	.description {
		display: -webkit-box;
		max-width: 75ch;
		overflow: hidden;
		font-size: 14px;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
	}
	.until {
		width: 160px;
	}
	.until:empty {
		display: none;
	}
	@media (max-width: 700px) {
		/* Picture and buttons first, the text gets the full width below */
		li {
			grid-template-columns: 20px 160px minmax(0, 1fr);
			gap: 10px 12px;
		}
		.action {
			grid-column: 3;
			grid-row: 1;
			justify-self: end;
		}
		.text {
			grid-column: 1 / -1;
		}
		.description {
			-webkit-line-clamp: 2;
			line-clamp: 2;
		}
	}
</style>
