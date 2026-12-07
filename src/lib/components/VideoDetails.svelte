<!-- The table of facts on the page of a video -->
<script lang="ts">
	import { formatDate, formatDuration } from '#lib/shared/format.ts';
	import { SOURCES } from '#lib/shared/sources.ts';
	import type { MediaItem } from '#lib/shared/types.ts';

	let { item }: { item: MediaItem } = $props();

	/** Only what is known about this video */
	const rows = $derived.by((): [string, string][] => {
		const all: [string, string | number | null][] = [
			['Serie', item.seriesTitle],
			['Staffel', item.season],
			['Folge', item.episode],
			['Sender', item.channel],
			['Gesendet am', formatDate(item.airedAt)],
			['Länge', formatDuration(item.durationSeconds)],
			['Genre', item.genre],
			['Jahr', item.year],
			['Verfügbar bis', formatDate(item.availableUntil)]
		];
		return all.flatMap(([label, value]) =>
			value === null || value === '' ? [] : [[label, String(value)]]
		);
	});
</script>

<section>
	<h2>Details</h2>
	<dl class="num">
		{#each rows as [label, value] (label)}
			<dt>{label}</dt>
			<dd>{value}</dd>
		{/each}
		<dt>Quelle</dt>
		<dd>
			{#if item.pageUrl}
				<a class="link" href={item.pageUrl} target="_blank" rel="external noreferrer">
					{SOURCES[item.source].name}
				</a>
			{:else}
				{SOURCES[item.source].name}
			{/if}
		</dd>
	</dl>
</section>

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
</style>
