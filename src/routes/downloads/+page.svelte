<script lang="ts">
	import { resolve } from '$app/paths';
	import { api } from '#lib/client/api.ts';
	import { queue } from '#lib/client/queue.svelte.ts';
	import { toast } from '#lib/client/toast.svelte.ts';
	import Icon from '#lib/components/Icon.svelte';
	import JobRow from '#lib/components/JobRow.svelte';
	import QueueUnit from '#lib/components/QueueUnit.svelte';
	import StatsStrip from '#lib/components/StatsStrip.svelte';
	import { queueSections } from '#lib/shared/units.ts';

	const sections = $derived(queueSections(queue.snapshot.jobs, queue.snapshot.batches));
	const finishedCount = $derived(
		sections.finished.reduce(
			(sum, unit) => sum + unit.jobs.filter((job) => job.state === 'done').length,
			0
		)
	);

	let dragged = $state<string | null>(null);
	let over = $state<string | null>(null);

	const move = (from: string, to: string) => toast.guard(() => api.reorder(from, to));

	function drop(to: string) {
		if (dragged && dragged !== to) void move(dragged, to);
		dragged = over = null;
	}

	/** Arrow keys on the handle reorder without a mouse */
	function key(event: KeyboardEvent, index: number) {
		const offset = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
		const from = sections.waiting[index];
		const to = sections.waiting[index + offset];
		if (!offset || !from || !to) return;
		event.preventDefault();
		void move(from.key, to.key);
	}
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
				<ol>
					{#each sections.waiting as unit, index (unit.key)}
						<li
							draggable="true"
							class:over={over === unit.key && dragged !== unit.key}
							ondragstart={(event) => {
								dragged = unit.key;
								event.dataTransfer?.setData('text/plain', unit.key);
							}}
							ondragover={(event) => {
								if (!dragged) return;
								event.preventDefault();
								over = unit.key;
							}}
							ondrop={(event) => {
								event.preventDefault();
								drop(unit.key);
							}}
							ondragend={() => (dragged = over = null)}
						>
							<button
								type="button"
								class="grip"
								onkeydown={(event) => key(event, index)}
								title="Ziehen oder mit Pfeiltasten verschieben"
								aria-label="Position {index + 1}, mit Pfeiltasten verschieben"
							>
								<Icon name="grip" size={14} />{index + 1}
							</button>
							<div class="unit"><QueueUnit {unit} /></div>
						</li>
					{/each}
				</ol>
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
	ol {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: grid;
		grid-template-columns: 44px minmax(0, 1fr);
		align-items: start;
		cursor: grab;
	}
	li.over {
		outline: 2px dashed var(--accent);
		outline-offset: 2px;
		border-radius: 8px;
	}
	.grip {
		display: flex;
		align-items: center;
		gap: 4px;
		height: 72px;
		padding: 0;
		font-family: var(--display);
		color: var(--muted);
		background: none;
		border: 0;
		cursor: grab;
	}
</style>
