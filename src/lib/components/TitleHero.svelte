<!-- The head of a title page: its picture fading into the page, with the facts over it -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { titleParams } from '#lib/shared/sources.ts';
	import type { Snippet } from 'svelte';
	import { formatDate, formatDuration } from '#lib/shared/format.ts';
	import { episodeCode } from '#lib/shared/naming.ts';
	import type { MediaItem, MediaType } from '#lib/shared/types.ts';
	import Availability from './Availability.svelte';
	import Flags from './Flags.svelte';
	import SourceLogo from './SourceLogo.svelte';

	interface Props {
		item: MediaItem;
		/** Facts this kind of page adds to the row */
		facts?: Snippet;
		actions: Snippet;
	}

	let { item, facts, actions }: Props = $props();

	const TYPES: Record<MediaType, string> = {
		series: 'Serie',
		film: 'Film',
		episode: 'Folge',
		clip: 'Clip'
	};
	const labels = $derived([TYPES[item.type], item.genre, item.channel].filter(Boolean));

	let failedUrl = $state<string | null>(null);
	const poster = $derived(item.posterUrl === failedUrl ? null : item.posterUrl);
</script>

<section class="hero" class:plain={!poster}>
	{#if poster}
		<div class="art">
			<img src={poster} alt="" onerror={() => (failedUrl = poster)} />
		</div>
	{/if}
	<div class="content">
		{#if item.seriesId}
			<a class="series" href={resolve('/titel/[source=source]/[id]', titleParams(item.seriesId))}>
				Alle Folgen von {item.seriesTitle}
			</a>
		{/if}
		<ul class="labels">
			<li class="source"><SourceLogo source={item.source} size={18} /></li>
			{#each labels as label, index (index)}<li>{label}</li>{/each}
		</ul>
		<h1>{item.title}</h1>
		<div class="facts num">
			<Flags {item} />
			{#if item.type !== 'series'}
				{#if episodeCode(item)}<span>{episodeCode(item)}</span>{/if}
				{#if item.durationSeconds !== null}
					<span>{formatDuration(item.durationSeconds)}</span>
				{/if}
				{#if item.year}<span>{item.year}</span>{/if}
				{#if item.airedAt}<span>Gesendet am {formatDate(item.airedAt)}</span>{/if}
			{/if}
			{@render facts?.()}
		</div>
		{#if item.description}<p class="description">{item.description}</p>{/if}
		{#if item.type !== 'series'}
			<div class="until"><Availability until={item.availableUntil} /></div>
		{/if}
		<div class="actions">{@render actions()}</div>
	</div>
</section>

<style>
	.hero {
		position: relative;
		display: flex;
		align-items: flex-end;
		min-height: 440px;
	}
	.art {
		position: absolute;
		inset: 0 0 0 auto;
		width: 72%;
		overflow: hidden;
		border-radius: 0 12px 12px 0;
	}
	.art::after {
		content: '';
		position: absolute;
		/* One pixel more, so no line of the picture shows at the edges */
		inset: -1px;
		background:
			linear-gradient(to right, var(--bg), rgb(16 17 20 / 0.86) 22%, transparent 58%),
			linear-gradient(to top, var(--bg), transparent 35%);
	}
	img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.content {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 14px;
		width: min(100%, 560px);
		padding: 32px 0 8px;
		text-shadow: 0 1px 4px rgb(0 0 0 / 0.8);
	}
	.plain {
		min-height: 0;
		background: linear-gradient(135deg, var(--raised), var(--surface) 60%);
		border-radius: 12px;
	}
	.plain .content {
		padding: 32px;
		text-shadow: none;
	}
	.series {
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.labels {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.labels li {
		padding: 1px 12px;
		font-size: 13px;
		background: rgb(255 255 255 / 0.14);
		border-radius: 20px;
	}
	.labels .source {
		display: flex;
		align-items: center;
		padding: 0;
		background: none;
	}
	h1 {
		font-size: clamp(32px, 5vw, 54px);
		overflow-wrap: anywhere;
	}
	.facts {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 14px;
		font-size: 14px;
	}
	.description {
		max-width: 60ch;
		font-size: 16px;
	}
	.until {
		width: 260px;
	}
	.until:empty {
		display: none;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px;
		margin-top: 4px;
		text-shadow: none;
	}
	@media (max-width: 640px) {
		.hero {
			flex-direction: column;
			align-items: stretch;
			min-height: 0;
		}
		.art {
			position: relative;
			width: 100%;
			aspect-ratio: 16 / 9;
			border-radius: 12px;
		}
		.art::after {
			background: linear-gradient(to top, var(--bg), transparent 55%);
		}
		.content {
			width: 100%;
			margin-top: -28px;
			padding-top: 0;
		}
		.plain .content {
			margin-top: 0;
			padding: 20px;
		}
	}
</style>
