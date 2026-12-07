<!-- Age rating and accessibility markers of a title, as small boxes in a surrounding row -->
<script lang="ts">
	import type { MediaItem } from '#lib/shared/types.ts';

	let { item }: { item: MediaItem } = $props();
</script>

{#if item.fsk !== null}<span>FSK {item.fsk}</span>{/if}
{#if item.hasSubtitles}<span title="Untertitel">UT</span>{/if}
{#if item.hasAudioDescription}<span title="Audiodeskription">AD</span>{/if}

<style>
	span {
		padding: 0 6px;
		font-size: 12px;
		font-weight: 600;
		border: 1px solid var(--muted);
		border-radius: 4px;
	}
</style>
