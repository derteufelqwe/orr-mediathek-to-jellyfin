<!-- Stays in view while episodes are ticked -->
<script lang="ts">
	import { episodeCount } from '#lib/client/labels.ts';

	interface Props {
		selected: number;
		onclear: () => void;
		ondownload: () => void;
	}

	let { selected, onclear, ondownload }: Props = $props();
</script>

<div class="selection">
	<span>{episodeCount(selected)} ausgewählt</span>
	<button type="button" class="btn small" onclick={onclear}>Auswahl aufheben</button>
	<button type="button" class="btn small primary" onclick={ondownload}>
		Auswahl herunterladen
	</button>
</div>

<style>
	.selection {
		position: sticky;
		bottom: 12px;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px;
		margin-top: 12px;
		padding: 10px 14px;
		background: var(--raised);
		border: 1px solid var(--accent);
		border-radius: 8px;
	}
	span {
		margin-right: auto;
		font-weight: 600;
	}
</style>
