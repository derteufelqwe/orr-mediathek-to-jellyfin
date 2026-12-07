<!-- The files a series download will write -->
<script lang="ts">
	import type { SeriesPlan } from '#lib/shared/naming.ts';

	interface Props {
		plan: SeriesPlan;
		/** The series folder as it will exist on the server */
		directory: string;
	}

	let { plan, directory }: Props = $props();
</script>

<div class="stack">
	<h3>Dateien</h3>
	<p class="meta path">in {directory}</p>
	{#if plan.problem}<p class="warning">{plan.problem}</p>{/if}
	<ul class="file-preview">
		{#each plan.rows as row (row.episode.id)}
			<li class:skipped={row.skipped}>
				{#if row.skipped}<s>{row.file}</s>{:else}{row.file}{/if}
				{#if row.note}<em>{row.note}</em>{/if}
			</li>
		{:else}
			<li class="skipped">Wähle mindestens eine Staffel.</li>
		{/each}
	</ul>
</div>

<style>
	ul {
		flex: none;
		max-height: 180px;
		margin: 0;
		overflow-y: auto;
		list-style: none;
	}
	.skipped {
		color: var(--muted);
	}
	em {
		margin-left: 8px;
		font-family: var(--body);
		font-style: normal;
		color: var(--warn);
	}
	.path {
		overflow-wrap: anywhere;
	}
</style>
