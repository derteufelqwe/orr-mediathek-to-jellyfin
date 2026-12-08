<!-- Where the uploads of this tab are -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { pipeline } from '#lib/client/pipeline.svelte.ts';
	import { uploads } from '#lib/client/uploads.svelte.ts';
	import { formatBytes, formatSpeed, formatTimeLeft, percent } from '#lib/shared/format.ts';
	import type { Job } from '#lib/shared/types.ts';
	import { jobTitle } from '#lib/shared/units.ts';
	import Icon from './Icon.svelte';
	import Meter from './Meter.svelte';

	interface Card {
		job: Job;
		name: string;
		size: number;
		tone: 'idle' | 'sending' | 'done' | 'failed';
		label: string;
		/** Absent once the file has arrived or the upload has failed */
		transfer?: { sent: number; fraction: number; speed: number | null | undefined };
	}

	/** In the order they are sent; removed and long finished ones drop out */
	const cards = $derived.by(() => {
		const byId = new Map(pipeline.snapshot.jobs.map((job) => [job.id, job]));
		return uploads.ids.flatMap((id) => byId.get(id) ?? []).map(describe);
	});

	function describe(job: Job): Card {
		const upload = job.source.kind === 'upload' ? job.source : null;
		const size = upload?.size ?? 0;
		const live = uploads.progress.get(job.id);
		const card = { job, size, name: upload?.originalName ?? '' };

		if (job.state === 'failed') return { ...card, tone: 'failed', label: 'Fehlgeschlagen' };
		if (job.state === 'done') return { ...card, tone: 'done', label: 'Fertig' };
		if (job.stage === 'process') return { ...card, tone: 'idle', label: 'Wird verarbeitet' };

		// The browser knows the bytes sent more exactly than the server's last state
		const sent = live?.sent ?? job.progress * size;
		const transfer = { sent, fraction: size ? sent / size : 0, speed: live?.bytesPerSecond };
		if (job.state === 'queued') {
			return { ...card, transfer, tone: 'idle', label: 'Wartet auf freien Platz' };
		}
		return live
			? { ...card, transfer, tone: 'sending', label: 'Lädt hoch' }
			: { ...card, transfer, tone: 'idle', label: 'Startet' };
	}
</script>

<ul class="plain-list uploads">
	{#each cards as { job, size, name, tone, label, transfer } (job.id)}
		<li>
			<span class="icon {tone}">
				<Icon name={tone === 'done' ? 'check' : 'upload'} size={20} />
			</span>
			<div class="heading">
				<div class="names">
					<div class="title">{jobTitle(job)}</div>
					<div class="file">{name}</div>
				</div>
				<span class="pill {tone}">{label}</span>
			</div>

			<div class="body num">
				{#if transfer}
					<div class="line">
						<span class="percent">{percent(transfer.fraction)} %</span>
						<span>{formatBytes(transfer.sent)} von {formatBytes(size)}</span>
					</div>
					<div
						class="bar"
						role="progressbar"
						aria-label="Upload von {name}"
						aria-valuemin="0"
						aria-valuemax="100"
						aria-valuenow={percent(transfer.fraction)}
					>
						<Meter fraction={transfer.fraction} />
					</div>
					{#if tone === 'sending'}
						<div class="line detail">
							{#if transfer.speed}
								<span>{formatSpeed(transfer.speed)}</span>
								<span>{formatTimeLeft((size - transfer.sent) / transfer.speed)}</span>
							{:else}
								<span>Geschwindigkeit wird gemessen …</span>
							{/if}
						</div>
					{/if}
				{:else if job.state === 'failed'}
					<p class="warning">{job.error ?? 'Der Upload ist fehlgeschlagen.'}</p>
				{:else}
					<p class="detail">
						{formatBytes(size)} übertragen ·
						{#if job.state === 'done'}
							liegt in der Bibliothek
						{:else}
							weiter in der <a class="link" href={resolve('/pipeline')}>Pipeline</a>
						{/if}
					</p>
				{/if}
			</div>
		</li>
	{/each}
</ul>

<style>
	.uploads {
		display: flex;
		flex-direction: column;
		gap: 10px;
		max-width: 760px;
	}
	li {
		display: grid;
		grid-template-columns: 40px minmax(0, 1fr);
		gap: 10px 14px;
		padding: 16px;
		background: var(--surface);
		border-radius: 8px;
	}
	.icon {
		display: grid;
		place-items: center;
		height: 40px;
		color: var(--muted);
		background: var(--raised);
		border-radius: 8px;
	}
	.heading {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
	}
	.names {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.title {
		font-weight: 600;
		line-height: 1.35;
	}
	.file {
		font: 11.5px/1.6 var(--mono);
		color: var(--muted);
	}
	.pill {
		flex: none;
		padding: 2px 10px;
		font-size: 12px;
		font-weight: 600;
		color: var(--muted);
		border: 1px solid currentColor;
		border-radius: 20px;
	}
	.sending {
		color: var(--accent);
	}
	.done {
		color: var(--ok);
	}
	.failed {
		color: var(--bad);
	}
	.body {
		grid-column: 2;
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 2px 16px;
	}
	.percent {
		font: 600 24px/1.2 var(--display);
	}
	.bar {
		margin-top: 6px;
		--meter-height: 8px;
		--meter-radius: 4px;
		--meter-transition: width 0.25s linear;
	}
	.detail {
		font-size: 13px;
		color: var(--muted);
	}
	.line.detail {
		margin-top: 6px;
	}
	@media (max-width: 600px) {
		li {
			grid-template-columns: minmax(0, 1fr);
		}
		.icon {
			display: none;
		}
		.body {
			grid-column: 1;
		}
		.heading {
			flex-direction: column;
			gap: 6px;
		}
	}
</style>
