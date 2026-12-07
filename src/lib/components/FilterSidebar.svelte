<script lang="ts">
	import { search } from '#lib/client/search.svelte.ts';
	import { SOURCE_IDS, SOURCES, unsupported } from '#lib/shared/sources.ts';
	import type { SearchType } from '#lib/shared/types.ts';
	import SourceLogo from './SourceLogo.svelte';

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
			<legend>Quelle</legend>
			{#each SOURCE_IDS as id (id)}
				{@const checked = search.sources.includes(id)}
				{@const reason = checked ? unsupported(id, search) : null}
				<label class="check">
					<input
						type="checkbox"
						value={id}
						bind:group={search.sources}
						onchange={() => search.changed()}
						disabled={checked && search.sources.length === 1}
					/>
					<SourceLogo source={id} size={14} />{SOURCES[id].shortName}
				</label>
				{#if reason}<p class="reason">{SOURCES[id].shortName}: {reason}</p>{/if}
			{/each}
		</fieldset>
		<fieldset>
			<legend>Typ</legend>
			{#each TYPES as [value, label] (value)}
				{@const offered = search.sources.some((id) => SOURCES[id].types.includes(value))}
				<label class="check" class:muted={!offered}>
					<input
						type="radio"
						name="type"
						{value}
						bind:group={search.type}
						onchange={() => search.changed()}
						disabled={!offered}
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
	.reason {
		margin-left: 24px;
		font-size: 13px;
		color: var(--warn);
	}
	@media (max-width: 900px) {
		summary {
			display: list-item;
			margin-bottom: 12px;
		}
	}
</style>
