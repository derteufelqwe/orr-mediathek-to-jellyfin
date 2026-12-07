<script lang="ts">
	import { dialogs } from '#lib/client/dialogs.svelte.ts';
	import SeriesDialog from './SeriesDialog.svelte';
	import VideoDialog from './VideoDialog.svelte';

	const close = () => dialogs.close();
</script>

<!-- Keyed by request so that every opening starts with a fresh form -->
{#key dialogs.request}
	{#if dialogs.request?.kind === 'video'}
		<VideoDialog item={dialogs.request.item} onclose={close} />
	{:else if dialogs.request?.kind === 'series'}
		<SeriesDialog
			seriesId={dialogs.request.seriesId}
			scope={dialogs.request.scope}
			onqueued={dialogs.request.onqueued}
			onclose={close}
		/>
	{/if}
{/key}
