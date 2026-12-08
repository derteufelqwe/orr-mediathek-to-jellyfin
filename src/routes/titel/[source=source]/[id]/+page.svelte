<script lang="ts">
	import { dialogs } from '#lib/client/dialogs.svelte.ts';
	import { episodeCount, seasonCount } from '#lib/client/labels.ts';
	import { pipeline } from '#lib/client/pipeline.svelte.ts';
	import EpisodeList from '#lib/components/EpisodeList.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import StatusBadge from '#lib/components/StatusBadge.svelte';
	import TitleHero from '#lib/components/TitleHero.svelte';
	import VideoDetails from '#lib/components/VideoDetails.svelte';
	import { allEpisodes, numberedSeasons } from '#lib/shared/seasons.ts';

	let { data } = $props();

	const detail = $derived(data.detail);
	const item = $derived(detail.kind === 'series' ? detail.series : detail.item);
	const seasons = $derived(detail.kind === 'series' ? detail.seasons : []);

	const episodes = $derived(allEpisodes(seasons).length);
	const numbered = $derived(numberedSeasons(seasons).length);
</script>

<svelte:head><title>{item.title} · Mediathek-Loader</title></svelte:head>

<div class="page">
	<TitleHero {item}>
		{#snippet facts()}
			{#if detail.kind === 'series'}
				<span>
					{episodeCount(episodes)}
					{numbered ? `in ${seasonCount(numbered)}` : 'verfügbar'}
				</span>
			{/if}
		{/snippet}
		{#snippet actions()}
			{#if detail.kind === 'video'}
				{#if pipeline.canDownload(item)}
					<button type="button" class="btn primary pill" onclick={() => dialogs.download(item)}>
						<Icon name="download" />Herunterladen
					</button>
				{/if}
				<StatusBadge itemId={item.id} />
			{:else if episodes}
				<button type="button" class="btn primary pill" onclick={() => dialogs.download(item)}>
					<Icon name="download" />Ganze Serie herunterladen
				</button>
			{/if}
		{/snippet}
	</TitleHero>

	{#if detail.kind === 'video'}
		<VideoDetails item={detail.item} />
	{:else if episodes}
		{#key item.id}
			<EpisodeList {detail} />
		{/key}
	{:else}
		<div class="empty">Zu dieser Sendung sind gerade keine Folgen abrufbar.</div>
	{/if}
</div>
