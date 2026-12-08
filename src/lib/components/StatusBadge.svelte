<script lang="ts">
	import { pipeline } from '#lib/client/pipeline.svelte.ts';

	let { itemId }: { itemId: string } = $props();

	const status = $derived(pipeline.statusOf(itemId));
</script>

{#if status}
	<span class="status num {status.tone}">{status.text}</span>
{/if}

<style>
	.status {
		font-size: 12px;
		font-weight: 600;
	}
	.library {
		color: var(--ok);
	}
	.active {
		color: var(--accent);
	}
	.waiting {
		color: var(--muted);
	}
	.failed {
		color: var(--bad);
	}
</style>
