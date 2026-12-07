<script lang="ts">
	import { resolve } from '$app/paths';
	import { titleParams } from '#lib/shared/sources.ts';
	import { itemSubtitle, qualityLabel } from '#lib/client/labels.ts';
	import { formatBytes } from '#lib/shared/format.ts';
	import type { Job } from '#lib/shared/types.ts';
	import JobActions from './JobActions.svelte';
	import SourceLogo from './SourceLogo.svelte';

	/** One-line form of a finished or waiting job */
	let { job }: { job: Job } = $props();

	const size = $derived(job.state === 'done' && job.downloadedBytes ? job.downloadedBytes : null);
</script>

<div class="line">
	<span class="tick">{job.state === 'done' ? '✓' : ''}</span>
	<span class="name">
		<SourceLogo source={job.item.source} size={11} />
		<a href={resolve('/titel/[source=source]/[id]', titleParams(job.item.id))}>{job.item.title}</a>
		<span class="muted">{itemSubtitle(job.item)}</span>
	</span>
	<span class="quality num">
		{qualityLabel(job.resolvedQuality ?? job.options.quality)}{size ? `, ${formatBytes(size)}` : ''}
	</span>
	<span class="actions">
		{#if job.state !== 'done'}<JobActions {job} />{/if}
	</span>
	{#if job.warning}<span class="note">{job.warning}</span>{/if}
</div>

<style>
	.line {
		display: grid;
		grid-template-columns: 1ch minmax(0, 1fr) auto auto;
		align-items: center;
		gap: 0 12px;
		min-height: 34px;
		padding: 2px 12px;
		font-size: 14px;
		border-bottom: 1px solid var(--line);
	}
	.line:last-child {
		border-bottom: 0;
	}
	.tick {
		color: var(--ok);
	}
	.name {
		overflow-wrap: anywhere;
	}
	.name a {
		margin-right: 12px;
	}
	.quality {
		font-size: 13px;
		text-align: right;
		color: var(--muted);
	}
	.note {
		grid-column: 2 / -1;
		font-size: 13px;
		color: var(--warn);
	}
</style>
