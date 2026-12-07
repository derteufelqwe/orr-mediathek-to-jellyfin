<!-- Folder and file names of a series download -->
<script lang="ts">
	import { status } from '#lib/client/status.svelte.ts';
	import { PATTERN_TOKENS } from '#lib/shared/naming.ts';
	import type { SeriesNaming } from '#lib/shared/types.ts';

	interface Props {
		naming: SeriesNaming;
		/** How many of the chosen episodes are in the library already */
		presentCount: number;
	}

	let { naming = $bindable(), presentCount }: Props = $props();

	let patternInput = $state<HTMLInputElement>();

	/** Puts a placeholder where the cursor is. */
	function insertToken(token: string) {
		if (!patternInput) return;
		patternInput.setRangeText(
			token,
			patternInput.selectionStart ?? 0,
			patternInput.selectionEnd ?? 0,
			'end'
		);
		naming.pattern = patternInput.value;
		patternInput.focus();
	}
</script>

<label class="form-field">
	Serienordner (unter {status.folders.shows})
	<input type="text" bind:value={naming.seriesFolder} />
</label>
<div class="stack">
	<label class="form-field">
		Dateinamen-Schema
		<input type="text" bind:value={naming.pattern} bind:this={patternInput} />
	</label>
	<div class="chips">
		{#each PATTERN_TOKENS as token (token)}
			<button type="button" onclick={() => insertToken(token)} title="Einfügen">{token}</button>
		{/each}
	</div>
	<label class="check">
		<input type="checkbox" bind:checked={naming.seasonFolders} />Unterordner je Staffel (Season 01)
	</label>
	<label class="check">
		<input type="checkbox" bind:checked={naming.skipExisting} />
		Folgen überspringen, die schon in Jellyfin sind ({presentCount})
	</label>
</div>
