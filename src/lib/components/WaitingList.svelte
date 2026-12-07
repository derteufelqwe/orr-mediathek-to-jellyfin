<!-- The units that wait for their turn, reordered by dragging or with the arrow keys -->
<script lang="ts">
	import { api } from '#lib/client/api.ts';
	import { toast } from '#lib/client/toast.svelte.ts';
	import type { Unit } from '#lib/shared/units.ts';
	import Icon from './Icon.svelte';
	import QueueUnit from './QueueUnit.svelte';

	let { units }: { units: Unit[] } = $props();

	let dragged = $state<string | null>(null);
	let over = $state<string | null>(null);

	const move = (from: string, to: string) => toast.guard(() => api.reorder(from, to));

	function drop(to: string) {
		if (dragged && dragged !== to) void move(dragged, to);
		dragged = over = null;
	}

	/** Arrow keys on the handle reorder without a mouse */
	function moveByKey(event: KeyboardEvent, index: number) {
		const offset = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
		const from = units[index];
		const to = units[index + offset];
		if (!offset || !from || !to) return;
		event.preventDefault();
		void move(from.key, to.key);
	}
</script>

<ol class="plain-list">
	{#each units as unit, index (unit.key)}
		<li
			draggable="true"
			class:over={over === unit.key && dragged !== unit.key}
			ondragstart={(event) => {
				dragged = unit.key;
				event.dataTransfer?.setData('text/plain', unit.key);
			}}
			ondragover={(event) => {
				if (!dragged) return;
				event.preventDefault();
				over = unit.key;
			}}
			ondrop={(event) => {
				event.preventDefault();
				drop(unit.key);
			}}
			ondragend={() => (dragged = over = null)}
		>
			<button
				type="button"
				class="grip"
				onkeydown={(event) => moveByKey(event, index)}
				title="Ziehen oder mit Pfeiltasten verschieben"
				aria-label="Position {index + 1}, mit Pfeiltasten verschieben"
			>
				<Icon name="grip" size={14} />{index + 1}
			</button>
			<div><QueueUnit {unit} /></div>
		</li>
	{/each}
</ol>

<style>
	ol {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	li {
		display: grid;
		grid-template-columns: 44px minmax(0, 1fr);
		align-items: start;
		cursor: grab;
	}
	li.over {
		outline: 2px dashed var(--accent);
		outline-offset: 2px;
		border-radius: 8px;
	}
	.grip {
		display: flex;
		align-items: center;
		gap: 4px;
		height: 72px;
		padding: 0;
		font-family: var(--display);
		color: var(--muted);
		background: none;
		border: 0;
		cursor: grab;
	}
</style>
