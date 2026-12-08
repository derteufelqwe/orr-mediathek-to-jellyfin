<!--
	A large area to drop files on, or to click for the file dialog. While it is shown, a file
	dropped next to it is ignored instead of replacing the page.
-->
<script lang="ts">
	import { formatBytes } from '#lib/shared/format.ts';
	import Icon from './Icon.svelte';

	let {
		accept,
		multiple,
		selected,
		onchoose
	}: {
		accept: string;
		multiple: boolean;
		/** What is chosen so far */
		selected: File[];
		/** With at least one file, which need not match `accept` when it was dropped */
		onchoose: (files: File[]) => void;
	} = $props();

	let over = $state(false);

	const total = $derived(selected.reduce((sum, file) => sum + file.size, 0));

	const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;

	function choose(list: FileList | null | undefined) {
		if (list?.length) onchoose([...list]);
	}

	function dragover(event: DragEvent) {
		if (!hasFiles(event)) return;
		event.preventDefault();
		event.dataTransfer!.dropEffect = 'copy';
		over = true;
	}

	function dragleave(event: DragEvent & { currentTarget: HTMLElement }) {
		// Also fires when moving onto a child
		if (!event.currentTarget.contains(event.relatedTarget as Node | null)) over = false;
	}

	function drop(event: DragEvent) {
		if (!hasFiles(event)) return;
		event.preventDefault();
		over = false;
		choose(event.dataTransfer?.files);
	}

	/** Runs after the area's own handlers, which have claimed the events meant for it */
	function outside(event: DragEvent) {
		if (event.defaultPrevented || !hasFiles(event)) return;
		event.preventDefault();
		event.dataTransfer!.dropEffect = 'none';
	}
</script>

<svelte:window ondragover={outside} ondrop={outside} />

<label
	class="drop"
	class:over
	class:filled={selected.length}
	ondragenter={dragover}
	ondragover={dragover}
	ondragleave={dragleave}
	ondrop={drop}
>
	<input
		class="sr-only"
		type="file"
		{accept}
		{multiple}
		onchange={(event) => {
			choose(event.currentTarget.files);
			// So that choosing the same file again counts as a change
			event.currentTarget.value = '';
		}}
	/>
	<span class="icon"><Icon name={selected.length && !over ? 'check' : 'upload'} size={26} /></span>
	{#if over}
		<b>Loslassen zum Auswählen</b>
	{:else if selected.length}
		<b class="name">
			{selected.length === 1 ? selected[0]!.name : `${selected.length} Dateien ausgewählt`}
		</b>
		<span class="hint num">{formatBytes(total)} · zum Ersetzen ziehen oder klicken</span>
	{:else}
		<b>{multiple ? 'Videodateien hierher ziehen' : 'Videodatei hierher ziehen'}</b>
		<span class="hint">
			oder <span class="link">vom Computer auswählen</span>{multiple ? ' · eine je Folge' : ''}
		</span>
	{/if}
</label>

<style>
	.drop {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 4px;
		min-height: 180px;
		padding: 24px 16px;
		text-align: center;
		background: var(--surface);
		border: 2px dashed var(--line);
		border-radius: 12px;
		cursor: pointer;
		transition:
			border-color 0.15s,
			background-color 0.15s;
	}
	.drop:hover {
		border-color: var(--muted);
	}
	.drop:has(:focus-visible) {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.filled {
		border-style: solid;
	}
	.drop.over {
		background: color-mix(in srgb, var(--accent) 10%, var(--surface));
		border-color: var(--accent);
		border-style: dashed;
	}
	.icon {
		display: grid;
		place-items: center;
		width: 52px;
		height: 52px;
		margin-bottom: 8px;
		color: var(--accent);
		background: var(--raised);
		border-radius: 50%;
	}
	.filled:not(.over) .icon {
		color: var(--ok);
	}
	.name {
		max-width: 100%;
		overflow-wrap: anywhere;
	}
</style>
