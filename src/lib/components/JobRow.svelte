<script lang="ts">
	import { activityLabel, jobQuality, jobSubtitle, stageSteps } from '#lib/client/labels.ts';
	import { formatBytes, percent } from '#lib/shared/format.ts';
	import type { Job } from '#lib/shared/types.ts';
	import { isRunning } from '#lib/shared/units.ts';
	import Icon from './Icon.svelte';
	import JobActions from './JobActions.svelte';
	import JobTitle from './JobTitle.svelte';
	import Meter from './Meter.svelte';
	import Thumbnail from './Thumbnail.svelte';

	let { job }: { job: Job } = $props();

	/** Below this, a size projected from the progress is too rough */
	const MIN_PROGRESS_FOR_ESTIMATE = 0.02;

	/** Remaining minutes. Streams and transcodes have no known size, so it is projected. */
	const remaining = $derived.by(() => {
		const projected =
			job.progress > MIN_PROGRESS_FOR_ESTIMATE ? job.downloadedBytes / job.progress : 0;
		const total = job.totalBytes ?? projected;
		if (!total || !job.bytesPerSecond) return null;
		return Math.max(1, Math.round((total - job.downloadedBytes) / job.bytesPerSecond / 60));
	});

	const steps = $derived(stageSteps(job));
	const current = $derived(job.stage === 'process' ? 1 : 0);
	const size = $derived(job.source.kind === 'upload' ? job.source.size : (job.totalBytes ?? null));
</script>

<div class="job">
	<div class="image">
		{#if job.source.kind === 'mediathek'}
			<Thumbnail item={job.source.item} showSource />
		{:else}
			<span class="file"><Icon name="upload" size={22} /></span>
		{/if}
	</div>
	<div class="text">
		<div>
			<span class="title"><JobTitle {job} /></span>
			<span class="hint">{jobSubtitle(job)}</span>
		</div>
		<ol class="plain-list steps" aria-label="Schritte">
			{#each steps as step, index (index)}
				<li
					class:passed={index < current}
					aria-current={index === current && job.state !== 'queued' ? 'step' : undefined}
				>
					{step}
				</li>
			{/each}
		</ol>
		<div class="path">
			{job.source.kind === 'upload' ? `${job.source.originalName} → ` : ''}{job.target}
		</div>
		{#if job.error}<div class="warning">{job.error}</div>{/if}
	</div>
	<div class="state num">
		{#if job.state === 'active' && job.waiting}
			{activityLabel(job)}
		{:else if job.state === 'active'}
			<b>{percent(job.progress)} %</b>
			{activityLabel(job)}
			{#if remaining}<br />noch {remaining} Min.{/if}
		{:else if job.state === 'paused'}
			<b>{percent(job.progress)} %</b>
			pausiert
		{:else}
			{jobQuality(job)}
			{#if size}<br />{formatBytes(size)}{/if}
		{/if}
	</div>
	<JobActions {job} />
	{#if isRunning(job)}
		<div class="progress" class:paused={job.state === 'paused'}>
			<Meter fraction={job.progress} />
		</div>
	{/if}
</div>

<style>
	.job {
		position: relative;
		display: grid;
		grid-template-columns: 96px minmax(0, 1fr) 150px auto;
		gap: 14px;
		align-items: center;
		min-height: 72px;
		padding: 9px 12px 11px 9px;
		overflow: hidden;
		background: var(--surface);
		border-radius: 8px;
	}
	.text {
		overflow-wrap: anywhere;
	}
	.title {
		margin-right: 8px;
		font-weight: 600;
	}
	.file {
		display: grid;
		place-items: center;
		aspect-ratio: 16 / 9;
		color: var(--muted);
		background: var(--raised);
		border-radius: 6px;
	}
	.steps {
		display: flex;
		flex-wrap: wrap;
		font-size: 12px;
		color: var(--muted);
	}
	.steps li + li::before {
		content: '→';
		margin-inline: 6px;
		color: var(--muted);
	}
	.steps .passed {
		color: var(--ok);
	}
	.steps [aria-current] {
		font-weight: 700;
		color: var(--accent);
	}
	.path {
		font: 11.5px/1.5 var(--mono);
		color: var(--muted);
	}
	.state {
		font-size: 13px;
		text-align: right;
		color: var(--muted);
	}
	.state b {
		display: block;
		font: 600 18px var(--display);
		color: var(--text);
	}
	.progress {
		position: absolute;
		right: 0;
		bottom: 0;
		left: 0;
		--meter-transition: width 0.5s linear;
	}
	.progress.paused {
		--meter-color: var(--muted);
	}
	@media (max-width: 600px) {
		.job {
			grid-template-columns: minmax(0, 1fr) auto;
		}
		.image,
		.path {
			display: none;
		}
		.state {
			grid-column: 1;
			grid-row: 2;
			text-align: left;
		}
		.state b {
			display: inline;
			margin-right: 8px;
			font-size: 14px;
		}
		.state br {
			display: none;
		}
	}
</style>
