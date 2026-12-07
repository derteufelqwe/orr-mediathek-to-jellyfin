<script lang="ts">
	import { count, daysLeft, formatDate } from '#lib/shared/format.ts';
	import Meter from './Meter.svelte';

	let { until }: { until: string | null } = $props();

	const SOON_DAYS = 14;
	/** The meter is full from half a year on */
	const FULL_METER_DAYS = 180;
	/** So that it never looks empty */
	const LEAST_FILL = 0.04;

	const days = $derived(daysLeft(until));
	const soon = $derived(days !== null && days <= SOON_DAYS);
	const fill = $derived(
		days === null ? 0 : Math.max(LEAST_FILL, Math.min(1, days / FULL_METER_DAYS))
	);
</script>

{#if days !== null}
	<div class="availability num" class:soon>
		<span class="bar"><Meter fraction={fill} /></span>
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
	.bar {
		display: block;
		margin-bottom: 3px;
		--meter-radius: 2px;
		--meter-color: var(--muted);
	}
	.soon {
		color: var(--warn);
	}
	.soon .bar {
		--meter-color: var(--warn);
	}
</style>
