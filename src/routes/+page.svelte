<script lang="ts">
	import { resolve } from '$app/paths';
	import { pipeline } from '#lib/client/pipeline.svelte.ts';
	import { status } from '#lib/client/status.svelte.ts';
	import DiskUsage from '#lib/components/DiskUsage.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { countState } from '#lib/shared/units.ts';

	const failed = $derived(countState(pipeline.snapshot.jobs, 'failed'));
</script>

<div class="page">
	<div>
		<h1>Mediathek-Loader</h1>
		<p class="muted">Filme und Serien in deine Jellyfin-Bibliothek bringen.</p>
	</div>

	<div class="cards">
		<a class="card" href={resolve('/suche')}>
			<Icon name="download" size={30} />
			<h2>Aus der Mediathek laden</h2>
			<p class="muted">Filme und Serien bei ZDF, ARD und ARTE suchen und herunterladen.</p>
		</a>
		<a class="card" href={resolve('/hochladen')}>
			<Icon name="upload" size={30} />
			<h2>Vom Computer hochladen</h2>
			<p class="muted">Eigene Filme oder Folgen in die Bibliothek legen.</p>
		</a>
	</div>

	<a class="summary num" href={resolve('/pipeline')}>
		<h3>Pipeline</h3>
		<span><b>{pipeline.counts.active}</b> aktiv</span>
		<span><b>{pipeline.counts.queued}</b> wartend</span>
		<span class:bad={failed}><b>{failed}</b> fehlgeschlagen</span>
		{#if status.current}
			<DiskUsage label="SSD" space={status.current.staging} />
			<DiskUsage label="HDD" space={status.current} />
		{/if}
	</a>
</div>

<style>
	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
		gap: 16px;
	}
	.card,
	.summary {
		background: var(--surface);
		border: 1px solid var(--line);
		border-radius: 10px;
	}
	.card:hover,
	.summary:hover {
		border-color: var(--accent);
	}
	.card {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 24px;
		color: var(--accent);
	}
	.card h2 {
		color: var(--text);
	}
	.summary {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 24px;
		padding: 14px 18px;
	}
	.bad {
		color: var(--bad);
	}
</style>
