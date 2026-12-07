<script lang="ts">
	import { unitProgress, type Unit } from '#lib/shared/units.ts';
	import JobLine from './JobLine.svelte';
	import JobRow from './JobRow.svelte';

	/** A single job, or a collapsible group for jobs queued together */
	let { unit }: { unit: Unit } = $props();

	const done = $derived(unit.jobs.filter((job) => job.state === 'done').length);
	const failed = $derived(unit.jobs.filter((job) => job.state === 'failed').length);
	let open = $state(true);
</script>

{#if unit.batch}
	<details bind:open>
		<summary>
			<b>{unit.batch.label}</b>
			<span class="muted num">
				{done} von {unit.jobs.length} fertig{failed ? `, ${failed} fehlgeschlagen` : ''}
			</span>
			<span class="progress"><span style:width="{unitProgress(unit) * 100}%"></span></span>
		</summary>
		<div class="jobs">
			<!-- Failed jobs are listed in their own section, where they can be retried -->
			{#each unit.jobs.filter((job) => job.state !== 'failed') as job (job.id)}
				{#if job.state === 'active' || job.state === 'paused'}
					<JobRow {job} />
				{:else}
					<JobLine {job} />
				{/if}
			{/each}
		</div>
	</details>
{:else}
	{#each unit.jobs as job (job.id)}
		{#if job.state === 'done'}
			<div class="single"><JobLine {job} /></div>
		{:else}
			<JobRow {job} />
		{/if}
	{/each}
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
	b {
		font-weight: 600;
	}
	summary .muted {
		font-size: 13px;
	}
	.progress {
		position: absolute;
		right: 0;
		bottom: 0;
		left: 0;
		height: 3px;
		background: var(--line);
	}
	.progress span {
		display: block;
		height: 100%;
		background: var(--accent);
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
