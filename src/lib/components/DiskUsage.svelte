<!-- Free space of one disk, with a bar for what is used -->
<script lang="ts">
	import { formatBytes } from '#lib/shared/format.ts';
	import Meter from './Meter.svelte';

	interface Props {
		label: string;
		space: { freeBytes: number | null; totalBytes: number | null };
	}

	let { label, space }: Props = $props();
</script>

{#if space.freeBytes !== null && space.totalBytes}
	<span
		title="{label}: {formatBytes(space.totalBytes - space.freeBytes)} von {formatBytes(
			space.totalBytes
		)} belegt"
	>
		{label} <b>{formatBytes(space.freeBytes)}</b> frei
		<span class="disk">
			<Meter fraction={(space.totalBytes - space.freeBytes) / space.totalBytes} />
		</span>
	</span>
{/if}

<style>
	.disk {
		display: inline-block;
		width: 70px;
		margin-left: 8px;
		vertical-align: middle;
		--meter-height: 4px;
		--meter-radius: 2px;
		--meter-color: var(--muted);
	}
	@media (max-width: 600px) {
		.disk {
			display: none;
		}
	}
</style>
