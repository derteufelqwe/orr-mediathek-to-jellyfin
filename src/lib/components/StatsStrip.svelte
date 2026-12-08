<script lang="ts">
	import { api } from '#lib/client/api.ts';
	import { pipeline } from '#lib/client/pipeline.svelte.ts';
	import { status } from '#lib/client/status.svelte.ts';
	import { toast } from '#lib/client/toast.svelte.ts';
	import { formatSpeed } from '#lib/shared/format.ts';
	import DiskUsage from './DiskUsage.svelte';

	/** Over the network: downloads and uploads, not the work on the server's disks */
	const speed = $derived(
		pipeline.snapshot.jobs
			.filter((job) => job.stage !== 'process')
			.reduce((sum, job) => sum + job.bytesPerSecond, 0)
	);

	const scan = () =>
		toast.guard(async () => {
			await api.scanLibrary();
			toast.show('Bibliotheks-Scan in Jellyfin gestartet');
		});
</script>

<div class="strip num">
	<span><b>{pipeline.counts.active}</b> aktiv, <b>{pipeline.counts.queued}</b> wartend</span>
	<span>{formatSpeed(speed)}</span>
	{#if status.current}
		<DiskUsage label="SSD" space={status.current.staging} />
		<DiskUsage label="HDD" space={status.current} />
	{/if}
	<button
		type="button"
		class="btn small"
		onclick={scan}
		disabled={!status.current?.jellyfin.configured}
		title={status.current?.jellyfin.configured
			? undefined
			: 'Setze JELLYFIN_URL und JELLYFIN_API_KEY'}
	>
		Jellyfin-Bibliothek scannen
	</button>
</div>

<style>
	.strip {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 0;
		min-height: 56px;
		padding: 8px 14px;
		background: var(--surface);
		border-radius: 8px;
	}
	.strip > :global(span) {
		padding: 0 18px;
		border-left: 1px solid var(--line);
	}
	.strip > :global(span:first-child) {
		padding-left: 4px;
		border-left: 0;
	}
	button {
		margin-left: auto;
	}
	@media (max-width: 600px) {
		.strip > :global(span) {
			padding: 0 8px;
			border-left: 0;
		}
	}
</style>
