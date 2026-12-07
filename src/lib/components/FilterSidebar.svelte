<script lang="ts">
	import { search } from '#lib/client/search.svelte.ts';
	import type { SearchType } from '#lib/shared/types.ts';

	const TYPES: [SearchType, string][] = [
		['all', 'Alles'],
		['series', 'Serien'],
		['video', 'Filme und Folgen'],
		['clip', 'Clips']
	];

	// Starts collapsed on narrow screens
	const wide = matchMedia('(min-width: 901px)').matches;
</script>

<details class="filters" open={wide}>
	<summary>Filter</summary>
	<div class="body">
		<label class="check">
			<input type="checkbox" bind:checked={search.missingOnly} />Nur was Jellyfin fehlt
		</label>
		<fieldset>
			<legend>Typ</legend>
			{#each TYPES as [value, label] (value)}
				<label class="check">
					<input
						type="radio"
						name="type"
						{value}
						bind:group={search.type}
						onchange={() => search.changed()}
					/>{label}
				</label>
			{/each}
		</fieldset>
		<fieldset>
			<legend>Barrierefreiheit</legend>
			<label class="check">
				<input
					type="checkbox"
					bind:checked={search.audioDescription}
					onchange={() => search.changed()}
				/>Mit Audiodeskription
			</label>
			<label class="check">
				<input
					type="checkbox"
					bind:checked={search.subtitles}
					onchange={() => search.changed()}
				/>Mit Untertiteln
			</label>
		</fieldset>
	</div>
</details>

<style>
	summary {
		display: none;
		font-weight: 600;
		cursor: pointer;
	}
	.body {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	fieldset {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin: 0;
		padding: 12px 0 0;
		border: 0;
		border-top: 1px solid var(--line);
	}
	legend {
		float: left;
		width: 100%;
		padding: 0;
		font-weight: 600;
	}
	legend + * {
		clear: left;
	}
	@media (max-width: 900px) {
		summary {
			display: list-item;
			margin-bottom: 12px;
		}
	}
</style>
