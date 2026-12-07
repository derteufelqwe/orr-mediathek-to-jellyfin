<script lang="ts">
	import { api } from '#lib/client/api.ts';
	import { queue } from '#lib/client/queue.svelte.ts';
	import { status } from '#lib/client/status.svelte.ts';
	import { toast } from '#lib/client/toast.svelte.ts';
	import { formatBytes, formatSpeed } from '#lib/shared/format.ts';

	const jobs = $derived(queue.snapshot.jobs);
	const active = $derived(jobs.filter((job) => job.state === 'active').length);
	const waiting = $derived(jobs.filter((job) => job.state === 'queued').length);
	const speed = $derived(jobs.reduce((sum, job) => sum + job.bytesPerSecond, 0));
	const free = $derived(status.current?.freeBytes ?? null);
	const total = $derived(status.current?.totalBytes ?? null);

	const scan = () =>
		toast.guard(async () => {
			await api.scanLibrary();
			toast.show('Bibliotheks-Scan in Jellyfin gestartet');
		});
</script>

<div class="strip num">
	<span><b>{active}</b> aktiv, <b>{waiting}</b> wartend</span>
	<span>{formatSpeed(speed)}</span>
	{#if free !== null && total}
		<span title="{formatBytes(total - free)} von {formatBytes(total)} belegt">
			<b>{formatBytes(free)}</b> frei
			<span class="meter"><span style:width="{((total - free) / total) * 100}%"></span></span>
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
	b {
		font-weight: 600;
	}
	.meter {
		display: inline-block;
		width: 90px;
		height: 4px;
		margin-left: 10px;
		overflow: hidden;
		vertical-align: middle;
		background: var(--line);
		border-radius: 2px;
	}
	.meter span {
		display: block;
		height: 100%;
		background: var(--muted);
	}
	button {
		margin-left: auto;
	}
	@media (max-width: 600px) {
		.strip > span {
			padding: 0 8px;
			border-left: 0;
		}
		.meter {
			display: none;
		}
	}
</style>
