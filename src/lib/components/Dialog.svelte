<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { MediaItem } from '#lib/shared/types.ts';
	import Icon from './Icon.svelte';
	import SourceLogo from './SourceLogo.svelte';
	import Thumbnail from './Thumbnail.svelte';

	interface Props {
		title: string;
		item?: MediaItem | null;
		onclose: () => void;
		onsubmit: () => void;
		meta?: Snippet;
		children: Snippet;
		footer: Snippet;
	}

	let { title, item = null, onclose, onsubmit, meta, children, footer }: Props = $props();

	const titleId = $props.id();
	let dialog: HTMLDialogElement;

	$effect(() => dialog.showModal());
</script>

<dialog bind:this={dialog} {onclose} aria-labelledby={titleId}>
	<form
		onsubmit={(event) => {
			event.preventDefault();
			onsubmit();
		}}
	>
		<header>
			{#if item}<div class="image"><Thumbnail {item} /></div>{/if}
			<div class="heading">
				<h2 id={titleId}>{title}</h2>
				<div class="meta num">
					{#if item}<SourceLogo source={item.source} size={12} />{/if}
					{@render meta?.()}
				</div>
			</div>
			<button
				type="button"
				class="icon-button"
				onclick={onclose}
				title="Schließen"
				aria-label="Schließen"
			>
				<Icon name="close" />
			</button>
		</header>
		<div class="body">{@render children()}</div>
		<footer>
			{@render footer()}
		</footer>
	</form>
</dialog>

<style>
	dialog {
		width: min(760px, calc(100% - 32px));
		max-height: min(860px, calc(100% - 32px));
		padding: 0;
		overflow: hidden;
		color: var(--text);
		background: var(--surface);
		border: 1px solid var(--line);
		border-radius: 12px;
	}
	dialog[open] {
		display: flex;
		flex-direction: column;
	}
	dialog::backdrop {
		background: rgb(0 0 0 / 0.6);
		backdrop-filter: blur(4px);
	}
	form {
		display: flex;
		flex-direction: column;
		min-height: 0;
	}
	header {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 14px 18px;
		border-bottom: 1px solid var(--line);
	}
	.image {
		flex: none;
		width: 96px;
	}
	.heading {
		flex: 1;
		min-width: 0;
	}
	.body {
		display: flex;
		flex-direction: column;
		gap: 18px;
		min-height: 0;
		padding: 18px;
		overflow-y: auto;
	}
	footer {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		align-items: center;
		gap: 10px;
		padding: 12px 18px;
		border-top: 1px solid var(--line);
	}

	/* Form layout shared by the download dialogs */
	.body :global(:is(input[type='text'], select, textarea)) {
		width: 100%;
	}
	.body :global(textarea) {
		resize: vertical;
	}
	.body :global(.field) {
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
		font-size: 13px;
		color: var(--muted);
	}
	.body :global(.field :is(input, select, textarea)) {
		font-size: 15px;
		color: var(--text);
	}
	.body :global(.two) {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		align-items: end;
		gap: 12px;
	}
	.body :global(.stack) {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.body :global(fieldset) {
		min-width: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}
	.body :global(legend) {
		margin-bottom: 8px;
		padding: 0;
		font-weight: 600;
	}
	.body :global(details > summary) {
		font-weight: 600;
		cursor: pointer;
	}
	.body :global(details > .stack) {
		padding-top: 10px;
	}
	.body :global(.preview) {
		padding: 10px 12px;
		font: 12px/1.6 var(--mono);
		overflow-wrap: anywhere;
		background: var(--bg);
		border-radius: 6px;
	}

	@media (max-width: 600px) {
		dialog {
			width: 100%;
			max-width: 100%;
			height: 100%;
			max-height: 100%;
			border: 0;
			border-radius: 0;
		}
		form,
		.body {
			flex: 1;
		}
		.image {
			display: none;
		}
		.body :global(.two) {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
