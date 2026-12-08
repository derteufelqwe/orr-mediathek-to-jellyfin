<!-- A job's title; Mediathek titles link to their page -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { titleParams } from '#lib/shared/sources.ts';
	import type { Job } from '#lib/shared/types.ts';
	import { jobTitle } from '#lib/shared/units.ts';

	let { job }: { job: Job } = $props();
</script>

{#if job.source.kind === 'mediathek'}
	<a href={resolve('/titel/[source=source]/[id]', titleParams(job.source.item.id))}>
		{jobTitle(job)}
	</a>
{:else}
	{jobTitle(job)}
{/if}
