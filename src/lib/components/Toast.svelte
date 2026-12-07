<script lang="ts">
	import { toast } from '#lib/client/toast.svelte.ts';
</script>

<div role="status" class:visible={toast.message}>{toast.message}</div>

<style>
	div {
		position: fixed;
		bottom: 24px;
		left: 50%;
		z-index: 20;
		width: max-content;
		max-width: calc(100% - 32px);
		transform: translateX(-50%);
		color: var(--bg);
		font-weight: 600;
		background: var(--text);
		border-radius: 8px;
	}
	.visible {
		padding: 10px 18px;
	}
</style>
