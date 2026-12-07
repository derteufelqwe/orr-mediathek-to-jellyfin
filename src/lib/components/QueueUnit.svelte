<script lang="ts">
	import { countState, isRunning, unitProgress, type Unit } from '#lib/shared/units.ts';
	import JobLine from './JobLine.svelte';
	import JobRow from './JobRow.svelte';
	import Meter from './Meter.svelte';

	/** A single job, or a collapsible group for jobs queued together */
	let { unit }: { unit: Unit } = $props();

	const done = $derived(countState(unit.jobs, 'done'));
	const failed = $derived(countState(unit.jobs, 'failed'));
	/** The job of a unit that is not a group */
	const single = $derived(unit.batch ? undefined : unit.jobs[0]);
	let open = $state(true);
</script>

{#if unit.batch}
	<details bind:open>
		<summary>
			<b>{unit.batch.label}</b>
			<span class="hint num">
				{done} von {unit.jobs.length} fertig{failed ? `, ${failed} fehlgeschlagen` : ''}
			</span>
			<span class="progress"><Meter fraction={unitProgress(unit)} /></span>
		</summary>
		<div class="jobs">
			<!-- Failed jobs are listed in their own section, where they can be retried -->
			{#each unit.jobs.filter((job) => job.state !== 'failed') as job (job.id)}
				{#if isRunning(job)}
					<JobRow {job} />
				{:else}
					<JobLine {job} />
				{/if}
			{/each}
		</div>
	</details>
{:else if single?.state === 'done'}
	<div class="single"><JobLine job={single} /></div>
{:else if single}
	<JobRow job={single} />
{/if}

<style>
	details,
	.single {
		overflow: hidden;
		background: var(--surface);
		border-radius: 8px;
	}
	summary {
		position: relative;
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 4px 14px;
		padding: 12px 14px 14px;
		cursor: pointer;
	}
	.progress {
		position: absolute;
		right: 0;
		bottom: 0;
		left: 0;
	}
	.jobs {
		padding-left: 20px;
		border-top: 1px solid var(--line);
	}
	@media (max-width: 600px) {
		.jobs {
			padding-left: 0;
		}
	}
</style>
