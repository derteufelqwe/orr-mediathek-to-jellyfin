<script lang="ts">
	import { resolve } from '$app/paths';
	import { titleParams } from '#lib/shared/sources.ts';
	import { SvelteSet } from 'svelte/reactivity';
	import { dialogs } from '#lib/client/dialogs.svelte.ts';
	import { seasonLabel } from '#lib/client/labels.ts';
	import { queue } from '#lib/client/queue.svelte.ts';
	import { count, formatDate } from '#lib/shared/format.ts';
	import type { SeriesDetail } from '#lib/shared/types.ts';
	import Availability from './Availability.svelte';
	import DownloadButton from './DownloadButton.svelte';
	import Flags from './Flags.svelte';
	import StatusBadge from './StatusBadge.svelte';
	import Thumbnail from './Thumbnail.svelte';

	let { detail }: { detail: SeriesDetail } = $props();

	// Follows the newest numbered season until another tab is chosen
	let season = $derived(
		detail.seasons.filter((entry) => entry.number !== null).at(-1)?.number ?? null
	);

	const picked = new SvelteSet<string>();
	const episodes = $derived(
		detail.seasons.find((entry) => entry.number === season)?.episodes ?? []
	);
	const several = $derived(detail.seasons.length > 1);

	let tabs = $state<HTMLDivElement>();

	// On narrow screens the tabs scroll sideways, so the open one is brought into view
	$effect(() => {
		const index = detail.seasons.findIndex((entry) => entry.number === season);
		const tab = tabs?.children[index] as HTMLElement | undefined;
		if (tabs && tab) {
			tabs.scrollLeft = tab.offsetLeft - (tabs.clientWidth - tab.offsetWidth) / 2;
		}
	});

	function toggle(id: string, checked: boolean) {
		if (checked) picked.add(id);
		else picked.delete(id);
	}
</script>

<section>
	{#if several}
		<div class="chips tabs" role="tablist" aria-label="Staffel" bind:this={tabs}>
			{#each detail.seasons as entry (entry.number)}
				<button
					type="button"
					role="tab"
					aria-selected={entry.number === season}
					onclick={() => (season = entry.number)}
				>
					{seasonLabel(entry.number)}
				</button>
			{/each}
		</div>
	{/if}

	<div class="head">
		<h2>{several || season !== null ? seasonLabel(season) : 'Folgen'}</h2>
		<span class="muted num">{count(episodes.length, 'Folge', 'Folgen')}</span>
		<!-- With a single season this would repeat "download the whole series" -->
		{#if several}
			<button
				type="button"
				class="btn pill"
				disabled={!episodes.some((episode) => queue.canDownload(episode))}
				onclick={() => dialogs.series(detail.series.id, { kind: 'seasons', seasons: [season] })}
			>
				{seasonLabel(season)} herunterladen
			</button>
		{/if}
	</div>

	<ul>
		{#each episodes as episode (episode.id)}
			{@const href = resolve('/titel/[source=source]/[id]', titleParams(episode.id))}
			<li>
				<input
					type="checkbox"
					checked={picked.has(episode.id)}
					disabled={!queue.canDownload(episode)}
					onchange={(event) => toggle(episode.id, event.currentTarget.checked)}
					aria-label="{episode.title} auswählen"
				/>
				<a class="image" {href} tabindex="-1" aria-hidden="true">
					<Thumbnail item={episode} showDuration />
				</a>
				<div class="text">
					<h3><a {href}>{episode.title}</a></h3>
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
		{/each}
	</ul>

	{#if picked.size}
		<div class="selection">
			<span>{count(picked.size, 'Folge', 'Folgen')} ausgewählt</span>
			<button type="button" class="btn small" onclick={() => picked.clear()}>
				Auswahl aufheben
			</button>
			<button
				type="button"
				class="btn small primary"
				onclick={() =>
					dialogs.series(detail.series.id, { kind: 'picked', episodeIds: [...picked] }, () =>
						picked.clear()
					)}
			>
				Auswahl herunterladen
			</button>
		</div>
	{/if}
</section>

<style>
	.tabs {
		position: relative;
		margin-bottom: 28px;
	}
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
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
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
	.selection {
		position: sticky;
		bottom: 12px;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px;
		margin-top: 12px;
		padding: 10px 14px;
		background: var(--raised);
		border: 1px solid var(--accent);
		border-radius: 8px;
	}
	.selection span {
		margin-right: auto;
		font-weight: 600;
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
		.head button {
			margin-left: 0;
		}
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
