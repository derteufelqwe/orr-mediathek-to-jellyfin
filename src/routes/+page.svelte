<script lang="ts">
	import { queue } from '#lib/client/queue.svelte.ts';
	import { search } from '#lib/client/search.svelte.ts';
	import FilterSidebar from '#lib/components/FilterSidebar.svelte';
	import ResultGrid from '#lib/components/ResultGrid.svelte';
	import ResultList from '#lib/components/ResultList.svelte';
	import SearchBar from '#lib/components/SearchBar.svelte';
	import { SOURCES } from '#lib/shared/sources.ts';

	const EXAMPLES = ['Der Bergdoktor', 'Tatort', 'heute-show', 'Babylon Berlin', 'Terra X'];

	const visible = $derived(
		search.missingOnly ? search.items.filter((item) => queue.canDownload(item)) : search.items
	);
	const hidden = $derived(search.items.length - visible.length);

	function example(term: string) {
		search.q = term;
		search.changed();
	}
</script>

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
						{:else if search.answered && !search.error}
							<!-- The sites count entries this app hides, so their total is only an estimate -->
							{search.next ? `ca. ${search.total} Treffer` : `${search.items.length} Treffer`}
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

				{#if !search.loading && !search.error}
					{#each search.skipped as { source, reason } (source)}
						<p class="muted">{SOURCES[source].shortName} nicht durchsucht: {reason}</p>
					{/each}
					{#each search.failed as { source, message } (source)}
						<p class="warning" role="alert">{message}</p>
					{/each}
				{/if}

				{#if search.error}
					<div class="empty">
						<p class="warning">{search.error}</p>
						<button type="button" class="btn" onclick={() => search.changed()}>
							Erneut versuchen
						</button>
					</div>
				{:else if search.answered && !search.loading && !visible.length}
					<div class="empty">
						{search.next
							? 'Bisher nichts Passendes. „Mehr laden“ sucht weiter.'
							: 'Keine Treffer. Entferne einen Filter oder suche nach einem kürzeren Begriff.'}
					</div>
				{/if}

				{#if search.layout === 'grid'}
					<ResultGrid items={visible} />
				{:else if visible.length}
					<ResultList items={visible} />
				{/if}

				{#if search.next}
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
