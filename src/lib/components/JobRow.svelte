<script lang="ts">
	import { resolve } from '$app/paths';
	import { titleParams } from '#lib/shared/sources.ts';
	import { itemSubtitle, qualityLabel } from '#lib/client/labels.ts';
	import { formatBytes } from '#lib/shared/format.ts';
	import type { Job } from '#lib/shared/types.ts';
	import JobActions from './JobActions.svelte';
	import Thumbnail from './Thumbnail.svelte';

	let { job }: { job: Job } = $props();

	const percent = $derived(Math.floor(job.progress * 100));

	/** Remaining minutes. Adaptive streams have no known size, so it is projected. */
	const remaining = $derived.by(() => {
		const total = job.totalBytes ?? (job.progress > 0.02 ? job.downloadedBytes / job.progress : 0);
		if (!total || !job.bytesPerSecond) return null;
		return Math.max(1, Math.round((total - job.downloadedBytes) / job.bytesPerSecond / 60));
	});
</script>

<div class="job">
	<div class="image"><Thumbnail item={job.item} showSource /></div>
	<div class="text">
		<a href={resolve('/titel/[source=source]/[id]', titleParams(job.item.id))}>
			<span class="title">{job.item.title}</span>
			<span class="sub">{itemSubtitle(job.item)}</span>
		</a>
		<div class="path">{job.target}</div>
		{#if job.error}<div class="warning">{job.error}</div>{/if}
	</div>
	<div class="state num">
		{#if job.state === 'active'}
			<b>{percent} %</b>
			{remaining ? `noch ${remaining} Min.` : 'startet'}
		{:else if job.state === 'paused'}
			<b>{percent} %</b>
			pausiert
		{:else}
			{qualityLabel(job.options.quality)}
			{#if job.totalBytes}<br />{formatBytes(job.totalBytes)}{/if}
		{/if}
	</div>
	<JobActions {job} />
	{#if job.state === 'active' || job.state === 'paused'}
		<div class="progress" class:paused={job.state === 'paused'}>
			<span style:width="{job.progress * 100}%"></span>
		</div>
	{/if}
</div>

<style>
	.job {
		position: relative;
		display: grid;
		grid-template-columns: 96px minmax(0, 1fr) 100px auto;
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
	.sub {
		font-size: 13px;
		color: var(--muted);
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
		height: 3px;
		background: var(--line);
	}
	.progress span {
		display: block;
		height: 100%;
		background: var(--accent);
		transition: width 0.5s linear;
	}
	.progress.paused span {
		background: var(--muted);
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
