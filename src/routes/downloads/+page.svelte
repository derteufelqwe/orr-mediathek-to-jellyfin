<script lang="ts">
	import { resolve } from '$app/paths';
	import { queue } from '#lib/client/queue.svelte.ts';
	import JobRow from '#lib/components/JobRow.svelte';
	import QueueUnit from '#lib/components/QueueUnit.svelte';
	import StatsStrip from '#lib/components/StatsStrip.svelte';
	import WaitingList from '#lib/components/WaitingList.svelte';
	import { countState, queueSections } from '#lib/shared/units.ts';

	const sections = $derived(queueSections(queue.snapshot.jobs, queue.snapshot.batches));
	const finishedCount = $derived(
		countState(
			sections.finished.flatMap((unit) => unit.jobs),
			'done'
		)
	);
</script>

<svelte:head><title>Downloads · Mediathek-Loader</title></svelte:head>

<div class="page">
	<h1>Downloads</h1>
	<StatsStrip />

	{#if sections.running.length}
		<section>
			<h2>Läuft</h2>
			{#each sections.running as unit (unit.key)}<QueueUnit {unit} />{/each}
		</section>
	{/if}

	{#if sections.waiting.length}
		<section>
			<h2>Wartet</h2>
			<p class="muted">Wird von oben nach unten abgearbeitet. Zum Umsortieren ziehen.</p>
			<WaitingList units={sections.waiting} />
		</section>
	{/if}

	{#if sections.failed.length}
		<section>
			<h2>Fehlgeschlagen</h2>
			{#each sections.failed as job (job.id)}<JobRow {job} />{/each}
		</section>
	{/if}

	{#if sections.finished.length}
		<details>
			<summary>Fertig ({finishedCount})</summary>
			<section>
				{#each sections.finished as unit (unit.key)}<QueueUnit {unit} />{/each}
			</section>
		</details>
	{/if}

	{#if !queue.snapshot.jobs.length}
		<div class="empty">
			Noch keine Downloads. <a class="btn" href={resolve('/')}>Titel suchen</a>
		</div>
	{/if}
</div>

<style>
	section {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	summary {
		font: 600 19px var(--display);
		cursor: pointer;
	}
	summary + section {
		margin-top: 8px;
	}
</style>
