<script lang="ts">
	import type { Snippet } from 'svelte';
	import { errorMessage } from '#lib/shared/errors.ts';
	import type { MediaItem } from '#lib/shared/types.ts';
	import Icon from './Icon.svelte';
	import SourceLogo from './SourceLogo.svelte';
	import Thumbnail from './Thumbnail.svelte';

	/** A modal form that closes once its submission succeeds and shows why if it fails */
	interface Props {
		title: string;
		item?: MediaItem | null;
		meta?: Snippet;
		children: Snippet;
		/** Left of the buttons, unless there is an error to show */
		summary?: Snippet;
		/** Whether the form can be sent */
		ready: boolean;
		submitLabel: string;
		onsubmit: () => Promise<void>;
		onclose: () => void;
	}

	let {
		title,
		item = null,
		meta,
		children,
		summary,
		ready,
		submitLabel,
		onsubmit,
		onclose
	}: Props = $props();

	const titleId = $props.id();
	let dialog: HTMLDialogElement;
	let submitting = $state(false);
	let error = $state('');

	$effect(() => dialog.showModal());

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!ready || submitting) return;
		submitting = true;
		error = '';
		try {
			await onsubmit();
			onclose();
		} catch (cause) {
			error = errorMessage(cause);
			submitting = false;
		}
	}
</script>

<dialog bind:this={dialog} {onclose} aria-labelledby={titleId}>
	<form onsubmit={submit}>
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
			{#if error}
				<p class="warning error" role="alert">{error}</p>
			{:else}
				{@render summary?.()}
			{/if}
			<button type="button" class="btn" onclick={onclose}>Abbrechen</button>
			<button type="submit" class="btn primary" disabled={!ready || submitting}>
				{submitLabel}
			</button>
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

	.error {
		margin-right: auto;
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
	}
</style>
