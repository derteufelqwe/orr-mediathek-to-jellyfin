<script lang="ts">
	import { api } from '#lib/client/api.ts';
	import { FOLDER_LABELS, itemSubtitle, qualityLabel } from '#lib/client/labels.ts';
	import { status } from '#lib/client/status.svelte.ts';
	import { toast } from '#lib/client/toast.svelte.ts';
	import { formatBytes, formatDate, formatDuration } from '#lib/shared/format.ts';
	import { defaultFileName, defaultFolder, nameProblem, singleTarget } from '#lib/shared/naming.ts';
	import type { AudioTrack, LibraryFolder, MediaItem, StreamOptions } from '#lib/shared/types.ts';
	import ChoicePicker from './ChoicePicker.svelte';
	import Dialog from './Dialog.svelte';

	/** The parent recreates this component for every item, so the form starts from the props */
	let { item, onclose }: { item: MediaItem; onclose: () => void } = $props();

	/** What the sites usually offer, so the loaded cards take the same room */
	const PLACEHOLDERS = 9;

	// svelte-ignore state_referenced_locally
	const initial = item;

	let streams = $state.raw<StreamOptions | null>(null);
	let loadError = $state('');
	let submitError = $state('');
	let submitting = $state(false);

	let quality = $state('');
	let audio = $state<AudioTrack>('main');
	let subtitles = $state(initial.hasSubtitles);
	let fileName = $state(defaultFileName(initial));
	let folder = $state<LibraryFolder>(defaultFolder(initial));
	const folders = (Object.keys(FOLDER_LABELS) as LibraryFolder[])
		.filter((kind) => kind !== 'shows' || initial.seriesTitle)
		.map((kind) => ({ id: kind, label: FOLDER_LABELS[kind] }));
	let title = $state(initial.title);
	let year = $state(initial.year ? String(initial.year) : '');
	let genre = $state(initial.genre ?? '');
	let plot = $state(initial.description);
	let writeNfo = $state(true);

	async function loadStreams() {
		loadError = '';
		try {
			const result = await api.qualities(initial.id);
			quality = result.qualities[0]?.id ?? '';
			subtitles = result.hasSubtitles;
			streams = result;
		} catch (error) {
			loadError = error instanceof Error ? error.message : String(error);
		}
	}
	void loadStreams();

	// The server sorts the adaptive streams before the direct files
	const qualities = $derived(
		(streams?.qualities ?? []).map((option) => ({
			id: option.id,
			label: qualityLabel(option.id),
			hint: option.sizeBytes ? `ca. ${formatBytes(option.sizeBytes)}` : ''
		}))
	);
	// Until the streams are known, the item says what to expect
	const hasDescription = $derived(
		streams ? streams.audioTracks.includes('ad') : initial.hasAudioDescription
	);
	const hasSubtitles = $derived(streams ? streams.hasSubtitles : initial.hasSubtitles);
	const nameError = $derived(nameProblem(fileName));
	const yearError = $derived(year && !/^\d{4}$/.test(year) ? 'Das Jahr hat vier Ziffern.' : null);
	const target = $derived(singleTarget(initial, status.folders, folder, fileName));
	const ready = $derived(Boolean(quality) && !nameError && !yearError && !submitting);

	async function submit() {
		if (!ready) return;
		submitting = true;
		submitError = '';
		try {
			await api.queueDownload({
				kind: 'single',
				itemId: initial.id,
				fileName,
				folder,
				options: { quality, audio, subtitles, writeNfo },
				metadata: { title, year: year ? Number(year) : null, genre, plot }
			});
			toast.show(`„${initial.title}“ zur Warteschlange hinzugefügt`);
			onclose();
		} catch (error) {
			submitError = error instanceof Error ? error.message : String(error);
			submitting = false;
		}
	}
</script>

<Dialog title={item.title} {item} {onclose} onsubmit={submit}>
	{#snippet meta()}
		<span>{itemSubtitle(item)}</span>
		<span>{formatDuration(item.durationSeconds)}</span>
		{#if item.availableUntil}<span>Bis {formatDate(item.availableUntil)} verfügbar</span>{/if}
	{/snippet}

	{#if loadError}
		<div class="empty">
			<p class="warning">{loadError}</p>
			<button type="button" class="btn" onclick={loadStreams}>Erneut versuchen</button>
		</div>
	{:else}
		<ChoicePicker
			legend="Qualität"
			choices={qualities}
			placeholders={streams ? 0 : PLACEHOLDERS}
			bind:value={quality}
		/>
	{/if}
	<div class="two">
		<label class="field">
			Tonspur
			<select bind:value={audio} disabled={!streams}>
				<option value="main">
					{streams?.originalAudio ? 'Originalton (nicht Deutsch)' : 'Deutsch'}
				</option>
				{#if hasDescription}<option value="ad">Deutsch mit Audiodeskription</option>{/if}
			</select>
		</label>
		<label class="check subtitle-check">
			<input type="checkbox" bind:checked={subtitles} disabled={!streams?.hasSubtitles} />
			{hasSubtitles ? 'Untertitel als .srt speichern' : 'Keine Untertitel verfügbar'}
		</label>
	</div>

	<label class="field">
		Dateiname (ohne Endung)
		<input type="text" bind:value={fileName} aria-invalid={nameError !== null} />
	</label>
	<ChoicePicker
		legend="Zielordner"
		choices={folders}
		bind:value={() => folder, (value) => (folder = value as LibraryFolder)}
	/>
	<div class="stack">
		<div class="preview">{status.fullPath(target)}</div>
		{#if nameError}<p class="warning">{nameError}</p>{/if}
	</div>

	<details open>
		<summary>Metadaten</summary>
		<div class="stack">
			<label class="field">Titel<input type="text" bind:value={title} /></label>
			<div class="two">
				<label class="field">
					Jahr<input type="text" inputmode="numeric" maxlength="4" bind:value={year} />
				</label>
				<label class="field">Genre<input type="text" bind:value={genre} /></label>
			</div>
			{#if yearError}<p class="warning">{yearError}</p>{/if}
			<label class="field">Beschreibung<textarea rows="3" bind:value={plot}></textarea></label>
			<label class="check">
				<input type="checkbox" bind:checked={writeNfo} />NFO-Datei und Poster speichern
			</label>
		</div>
	</details>

	{#snippet footer()}
		{#if submitError}<p class="warning error" role="alert">{submitError}</p>{/if}
		<button type="button" class="btn" onclick={onclose}>Abbrechen</button>
		<button type="submit" class="btn primary" disabled={!ready}>
			Zur Warteschlange hinzufügen
		</button>
	{/snippet}
</Dialog>

<style>
	.subtitle-check {
		padding-bottom: 9px;
	}
	.error {
		margin-right: auto;
	}
</style>
