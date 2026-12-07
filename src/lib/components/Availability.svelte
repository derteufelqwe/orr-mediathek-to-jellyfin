<script lang="ts">
	import { count, daysLeft, formatDate } from '#lib/shared/format.ts';

	let { until }: { until: string | null } = $props();

	const days = $derived(daysLeft(until));
	const soon = $derived(days !== null && days <= 14);
	/** The meter is full from half a year on */
	const width = $derived(days === null ? 0 : Math.max(4, Math.min(100, days / 1.8)));
</script>

{#if days !== null}
	<div class="availability num" class:soon>
		<span class="meter"><span style:width="{width}%"></span></span>
		{soon
			? `Nur noch ${count(days, 'Tag', 'Tage')} verfügbar`
			: `Verfügbar bis ${formatDate(until)}`}
	</div>
{/if}

<style>
	.availability {
		font-size: 12px;
		color: var(--muted);
	}
	.meter {
		display: block;
		height: 3px;
		margin-bottom: 3px;
		overflow: hidden;
		background: var(--line);
		border-radius: 2px;
	}
	.meter span {
		display: block;
		height: 100%;
		background: var(--muted);
	}
	.soon {
		color: var(--warn);
	}
	.soon .meter span {
		background: var(--warn);
	}
</style>
