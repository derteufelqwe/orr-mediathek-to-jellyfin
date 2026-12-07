<script lang="ts">
	import { search } from '#lib/client/search.svelte.ts';
	import { MAX_QUERY_LENGTH } from '#lib/shared/limits.ts';
	import Icon from './Icon.svelte';

	let input: HTMLInputElement;

	$effect(() => input.focus({ preventScroll: true }));

	function clear() {
		search.q = '';
		search.changed();
		input.focus();
	}
</script>

<form
	role="search"
	onsubmit={(event) => {
		event.preventDefault();
		search.changed();
	}}
>
	<div class="field">
		<span class="magnifier"><Icon name="search" size={20} /></span>
		<input
			bind:this={input}
			bind:value={search.q}
			oninput={() => search.typed()}
			type="search"
			id="q"
			placeholder="Titel oder Sendung suchen"
			aria-label="Mediathek durchsuchen"
			autocomplete="off"
			maxlength={MAX_QUERY_LENGTH}
		/>
		{#if search.q}
			<button
				type="button"
				class="icon-button clear"
				onclick={clear}
				title="Eingabe löschen"
				aria-label="Eingabe löschen"
			>
				<Icon name="close" size={16} />
			</button>
		{/if}
	</div>
	<select bind:value={search.sort} onchange={() => search.changed()} aria-label="Sortierung">
		<option value="relevance">Relevanz</option>
		<option value="date">Neueste zuerst</option>
	</select>
</form>

<style>
	form {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px;
	}
	.field {
		position: relative;
		flex: 1 1 280px;
		max-width: 720px;
	}
	input {
		width: 100%;
		height: 48px;
		padding: 0 44px;
		font-size: 18px;
		background: var(--surface);
		border-radius: 8px;
	}
	input:focus {
		border-color: var(--accent);
	}
	input::-webkit-search-cancel-button {
		display: none;
	}
	.magnifier {
		position: absolute;
		top: 14px;
		left: 14px;
		display: flex;
		color: var(--muted);
		pointer-events: none;
	}
	.clear {
		position: absolute;
		top: 8px;
		right: 8px;
	}
	select {
		height: 48px;
		border-radius: 8px;
	}
</style>
