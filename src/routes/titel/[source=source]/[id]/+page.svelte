<script lang="ts">
	import { dialogs } from '#lib/client/dialogs.svelte.ts';
	import { queue } from '#lib/client/queue.svelte.ts';
	import EpisodeList from '#lib/components/EpisodeList.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import StatusBadge from '#lib/components/StatusBadge.svelte';
	import TitleHero from '#lib/components/TitleHero.svelte';
	import { count, formatDate, formatDuration } from '#lib/shared/format.ts';
	import { SOURCES } from '#lib/shared/sources.ts';
	import type { MediaItem } from '#lib/shared/types.ts';

	let { data } = $props();

	const detail = $derived(data.detail);
	const item = $derived(detail.kind === 'series' ? detail.series : detail.item);
	const seasons = $derived(detail.kind === 'series' ? detail.seasons : []);

	const episodeCount = $derived(seasons.reduce((sum, entry) => sum + entry.episodes.length, 0));
	/** Numbered seasons; the rest are episodes without a number */
	const seasonCount = $derived(seasons.filter((entry) => entry.number !== null).length);

	function rows(video: MediaItem): [string, string][] {
		const all: [string, string | number | null][] = [
			['Serie', video.seriesTitle],
			['Staffel', video.season],
			['Folge', video.episode],
			['Sender', video.channel],
			['Gesendet am', formatDate(video.airedAt)],
			['Länge', formatDuration(video.durationSeconds)],
			['Genre', video.genre],
			['Jahr', video.year],
			['Verfügbar bis', formatDate(video.availableUntil)]
		];
		return all.flatMap(([label, value]) =>
			value === null || value === '' ? [] : [[label, String(value)]]
		);
	}
</script>

<svelte:head><title>{item.title} · Mediathek-Loader</title></svelte:head>

<div class="page">
	<TitleHero {item}>
		{#snippet facts()}
			{#if detail.kind === 'series'}
				<span>
					{count(episodeCount, 'Folge', 'Folgen')}
					{seasonCount ? `in ${count(seasonCount, 'Staffel', 'Staffeln')}` : 'verfügbar'}
				</span>
			{/if}
		{/snippet}
		{#snippet actions()}
			{#if detail.kind === 'video'}
				{#if queue.canDownload(item)}
					<button type="button" class="btn primary pill" onclick={() => dialogs.download(item)}>
						<Icon name="download" />Herunterladen
					</button>
				{/if}
				<StatusBadge itemId={item.id} />
			{:else if episodeCount}
				<button
					type="button"
					class="btn primary pill"
					onclick={() => dialogs.series(item.id, { kind: 'all' })}
				>
					<Icon name="download" />Ganze Serie herunterladen
				</button>
			{/if}
		{/snippet}
	</TitleHero>

	{#if detail.kind === 'video'}
		<section>
			<h2>Details</h2>
			<dl class="num">
				{#each rows(detail.item) as [label, value] (label)}
					<dt>{label}</dt>
					<dd>{value}</dd>
				{/each}
				<dt>Quelle</dt>
				<dd>
					{#if item.pageUrl}
						<a class="origin" href={item.pageUrl} target="_blank" rel="external noreferrer">
							{SOURCES[item.source].name}
						</a>
					{:else}
						{SOURCES[item.source].name}
					{/if}
				</dd>
			</dl>
		</section>
	{:else if episodeCount}
		{#key item.id}
			<EpisodeList {detail} />
		{/key}
	{:else}
		<div class="empty">Zu dieser Sendung sind gerade keine Folgen abrufbar.</div>
	{/if}
</div>

<style>
	section {
		padding-top: 20px;
		border-top: 1px solid var(--line);
	}
	dl {
		display: grid;
		grid-template-columns: max-content minmax(0, 1fr);
		gap: 6px 32px;
		margin: 12px 0 0;
	}
	dt {
		color: var(--muted);
	}
	dd {
		margin: 0;
		overflow-wrap: anywhere;
	}
	.origin {
		text-decoration: underline;
		text-underline-offset: 3px;
	}
</style>
