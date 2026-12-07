<script lang="ts">
	import { api } from '#lib/client/api.ts';
	import { queue } from '#lib/client/queue.svelte.ts';
	import { status } from '#lib/client/status.svelte.ts';
	import { toast } from '#lib/client/toast.svelte.ts';
	import { formatBytes, formatSpeed } from '#lib/shared/format.ts';
	import Meter from './Meter.svelte';

	const speed = $derived(queue.snapshot.jobs.reduce((sum, job) => sum + job.bytesPerSecond, 0));
	const free = $derived(status.current?.freeBytes ?? null);
	const total = $derived(status.current?.totalBytes ?? null);

	const scan = () =>
		toast.guard(async () => {
			await api.scanLibrary();
			toast.show('Bibliotheks-Scan in Jellyfin gestartet');
		});
</script>

<div class="strip num">
	<span><b>{queue.counts.active}</b> aktiv, <b>{queue.counts.queued}</b> wartend</span>
	<span>{formatSpeed(speed)}</span>
	{#if free !== null && total}
		<span title="{formatBytes(total - free)} von {formatBytes(total)} belegt">
			<b>{formatBytes(free)}</b> frei
			<span class="disk"><Meter fraction={(total - free) / total} /></span>
		</span>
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
	.strip > span {
		padding: 0 18px;
		border-left: 1px solid var(--line);
	}
	.strip > span:first-child {
		padding-left: 4px;
		border-left: 0;
	}
	.disk {
		display: inline-block;
		width: 90px;
		margin-left: 10px;
		vertical-align: middle;
		--meter-height: 4px;
		--meter-radius: 2px;
		--meter-color: var(--muted);
	}
	button {
		margin-left: auto;
	}
	@media (max-width: 600px) {
		.strip > span {
			padding: 0 8px;
			border-left: 0;
		}
		.disk {
			display: none;
		}
	}
</style>
