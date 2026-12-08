<script lang="ts">
	import { pipeline } from '#lib/client/pipeline.svelte.ts';
	import { search } from '#lib/client/search.svelte.ts';
	import ErrorRetry from '#lib/components/ErrorRetry.svelte';
	import FilterSidebar from '#lib/components/FilterSidebar.svelte';
	import ResultGrid from '#lib/components/ResultGrid.svelte';
	import ResultList from '#lib/components/ResultList.svelte';
	import SearchBar from '#lib/components/SearchBar.svelte';
	import { SOURCES } from '#lib/shared/sources.ts';

	const EXAMPLES = ['Der Bergdoktor', 'Tatort', 'heute-show', 'Babylon Berlin', 'Terra X'];

	const result = $derived(search.result);
	const visible = $derived(
		search.missingOnly ? result.items.filter((item) => pipeline.canDownload(item)) : result.items
	);
	const hidden = $derived(result.items.length - visible.length);

	function example(term: string) {
		search.q = term;
		search.changed();
	}
</script>

<svelte:head><title>Mediathek · Mediathek-Loader</title></svelte:head>

<div class="page">
	<SearchBar />
	<div class="layout">
		<FilterSidebar />
		<div class="results" aria-busy={search.loading}>
			{#if !search.q.trim()}
				<div class="empty">
					<p>Suche nach einem Film, einer Serie oder einer Folge.</p>
					<div class="chips">
						{#each EXAMPLES as term (term)}
							<button type="button" onclick={() => example(term)}>{term}</button>
						{/each}
					</div>
				</div>
			{:else}
				<div class="head">
					<p class="muted num" role="status">
						{#if search.loading}
							Suche läuft…
						{:else if result.answered && !result.error}
							<!-- The sites count entries this app hides, so their total is only an estimate -->
							{result.next ? `ca. ${result.total} Treffer` : `${result.items.length} Treffer`}
							{#if hidden}({hidden} ausgeblendet){/if}
						{/if}
					</p>
					<span class="toggle" role="group" aria-label="Darstellung">
						<button
							type="button"
							class="btn small"
							aria-pressed={search.layout === 'list'}
							onclick={() => (search.layout = 'list')}
						>
							Liste
						</button>
						<button
							type="button"
							class="btn small"
							aria-pressed={search.layout === 'grid'}
							onclick={() => (search.layout = 'grid')}
						>
							Raster
						</button>
					</span>
				</div>

				{#if !search.loading && !result.error}
					{#each result.skipped as { source, reason } (source)}
						<p class="muted">{SOURCES[source].shortName} nicht durchsucht: {reason}</p>
					{/each}
					{#each result.failed as { source, message } (source)}
						<p class="warning" role="alert">{message}</p>
					{/each}
				{/if}

				{#if result.error}
					<ErrorRetry message={result.error} onretry={() => search.changed()} />
				{:else if result.answered && !search.loading && !visible.length}
					<div class="empty">
						{result.next
							? 'Bisher nichts Passendes. „Mehr laden“ sucht weiter.'
							: 'Keine Treffer. Entferne einen Filter oder suche nach einem kürzeren Begriff.'}
					</div>
				{/if}

				{#if search.layout === 'grid'}
					<ResultGrid items={visible} />
				{:else if visible.length}
					<ResultList items={visible} />
				{/if}

				{#if result.next}
					<button
						type="button"
						class="btn more"
						onclick={() => search.loadMore()}
						disabled={search.loading}
					>
						Mehr laden
					</button>
				{/if}
			{/if}
		</div>
	</div>
</div>

<style>
	.layout {
		display: grid;
		grid-template-columns: 200px minmax(0, 1fr);
		gap: 32px;
		align-items: start;
	}
	.results {
		display: flex;
		flex-direction: column;
		gap: 12px;
		min-width: 0;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
	}
	.toggle {
		display: inline-flex;
	}
	.toggle .btn {
		border-radius: 0;
	}
	.toggle .btn:first-child {
		border-radius: 6px 0 0 6px;
	}
	.toggle .btn:last-child {
		border-radius: 0 6px 6px 0;
	}
	.toggle .btn[aria-pressed='true'] {
		color: var(--bg);
		background: var(--text);
	}
	.more {
		align-self: center;
	}
	@media (max-width: 900px) {
		.layout {
			grid-template-columns: minmax(0, 1fr);
			gap: 16px;
		}
	}
</style>
