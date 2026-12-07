<!-- A radio group drawn as a row of cards -->
<script lang="ts" module>
	export interface Choice {
		id: string;
		label: string;
		hint?: string;
	}
</script>

<script lang="ts">
	interface Props {
		legend: string;
		choices: Choice[];
		value: string;
		/** While above 0 the choices are still loading and this many stand-ins hold their place */
		placeholders?: number;
	}

	let { legend, choices, value = $bindable(), placeholders = 0 }: Props = $props();

	const name = $props.id();
</script>

<fieldset aria-busy={placeholders > 0}>
	<legend>{legend}</legend>
	<div class="cards">
		{#if placeholders}
			{#each { length: placeholders }, index (index)}
				<div class="card" aria-hidden="true">
					<b class="shimmer">&nbsp;</b>
					<span class="shimmer">&nbsp;</span>
				</div>
			{/each}
		{:else}
			{#each choices as choice (choice.id)}
				<label class="card">
					<input type="radio" {name} value={choice.id} bind:group={value} />
					<b>{choice.label}</b>
					{#if choice.hint}<span class="num">{choice.hint}</span>{/if}
				</label>
			{/each}
		{/if}
	</div>
	{#if placeholders}<p class="loading" role="status">{legend} wird geladen…</p>{/if}
</fieldset>

<style>
	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
		gap: 8px;
	}
	.card {
		position: relative;
		display: flex;
		flex-direction: column;
		padding: 8px 12px;
		background: var(--bg);
		border: 1px solid var(--line);
		border-radius: 8px;
	}
	label {
		cursor: pointer;
	}
	input {
		position: absolute;
		opacity: 0;
	}
	b {
		font: 600 17px var(--display);
	}
	span {
		font-size: 13px;
		color: var(--muted);
	}
	label:has(input:checked) {
		border-color: var(--accent);
		box-shadow: inset 0 0 0 1px var(--accent);
	}
	label:has(input:focus-visible) {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	/* Bars as tall as the text they stand for, so nothing moves when it arrives */
	.shimmer {
		background: linear-gradient(100deg, var(--raised) 35%, var(--line) 50%, var(--raised) 65%) 0 0 /
			300% 100%;
		border-radius: 4px;
		/* Thinner than the line without changing its height */
		transform: scaleY(0.65);
		animation: sweep 1.4s linear infinite;
	}
	b.shimmer {
		width: 70%;
	}
	span.shimmer {
		width: 90%;
	}
	@keyframes sweep {
		from {
			background-position: 100% 0;
		}
		to {
			background-position: 0 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.shimmer {
			animation: none;
		}
	}
	/* Only for screen readers */
	.loading {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
