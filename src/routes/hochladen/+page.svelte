<script lang="ts">
	import { resolve } from '$app/paths';
	import { api } from '#lib/client/api.ts';
	import { pipeline } from '#lib/client/pipeline.svelte.ts';
	import { status } from '#lib/client/status.svelte.ts';
	import { toast } from '#lib/client/toast.svelte.ts';
	import { uploads } from '#lib/client/uploads.svelte.ts';
	import FileDrop from '#lib/components/FileDrop.svelte';
	import UploadList from '#lib/components/UploadList.svelte';
	import { errorMessage } from '#lib/shared/errors.ts';
	import { formatBytes } from '#lib/shared/format.ts';
	import {
		guessEpisode,
		planUpload,
		VIDEO_EXTENSIONS,
		videoExtension
	} from '#lib/shared/naming.ts';
	import type { UploadRequest } from '#lib/shared/types.ts';

	interface Row {
		file: File;
		episode: number | null;
		title: string;
	}

	let kind = $state<'film' | 'series'>('film');
	let title = $state('');
	let year = $state<number | null>(null);
	let seriesTitle = $state('');
	let season = $state<number | null>(1);
	let rows = $state<Row[]>([]);
	let error = $state('');
	/** About the files chosen last, shown next to where they were dropped */
	let notice = $state('');
	let submitting = $state(false);

	const request = $derived.by((): UploadRequest | null => {
		const first = rows[0];
		if (!first) return null;
		const size = ({ name, size }: File) => ({ name, size });
		if (kind === 'film') {
			return title.trim() ? { kind, title, year, file: size(first.file) } : null;
		}
		const episodes = rows.flatMap(({ file, episode, title }) =>
			episode === null ? [] : [{ ...size(file), episode, title }]
		);
		if (!seriesTitle.trim() || season === null || episodes.length < rows.length) return null;
		return { kind, seriesTitle, season, episodes };
	});
	const targets = $derived(
		request ? planUpload(request, status.folders).map(({ target }) => status.fullPath(target)) : []
	);

	function nameWithoutExtension(file: File): string {
		return file.name.replace(/\.[^.]+$/, '');
	}

	/** Fills the fields with what the file names say. */
	function choose(files: File[]) {
		error = '';
		const videos = files.filter((file) => videoExtension(file.name));
		if (!videos.length) {
			notice = `Keine Videodatei. Möglich sind ${VIDEO_EXTENSIONS.join(', ')}.`;
			return;
		}
		let sorted = videos.toSorted((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
		notice =
			videos.length < files.length ? 'Dateien, die keine Videos sind, wurden ausgelassen.' : '';
		if (kind === 'film' && sorted.length > 1) {
			sorted = sorted.slice(0, 1);
			notice = 'Ein Film ist eine einzelne Datei. Für mehrere Folgen wähle „Serienfolgen“.';
		}
		rows = sorted.map((file, index) => {
			const guess = guessEpisode(file.name);
			return { file, episode: guess?.episode ?? index + 1, title: guess?.title ?? '' };
		});
		const [first] = sorted;
		if (!first) return;
		if (kind === 'series') {
			season = guessEpisode(first.name)?.season ?? season;
		} else {
			const match = /^(.*?)[\s._]*[([]?((?:19|20)\d\d)[)\]]?/.exec(nameWithoutExtension(first));
			title = (match?.[1] || nameWithoutExtension(first)).replace(/[._]+/g, ' ').trim();
			year = match?.[1] ? Number(match[2]) : null;
		}
	}

	function reset() {
		rows = [];
		notice = '';
		title = '';
		year = null;
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!request || submitting) return;
		submitting = true;
		error = '';
		try {
			const files = rows.map((row) => row.file);
			const { ids } = await api.createUpload(request);
			uploads.add(ids, files);
			uploads.sync(pipeline.snapshot);
			toast.show('Upload vorgemerkt. Lass diesen Tab offen.');
			reset();
		} catch (cause) {
			error = errorMessage(cause);
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head><title>Hochladen · Mediathek-Loader</title></svelte:head>

<div class="page">
	<h1>Hochladen</h1>

	<form onsubmit={submit}>
		<fieldset class="form-group kind">
			<legend>Was lädst du hoch?</legend>
			<label class="check">
				<input type="radio" bind:group={kind} value="film" onchange={reset} />Film
			</label>
			<label class="check">
				<input type="radio" bind:group={kind} value="series" onchange={reset} />Serienfolgen
			</label>
		</fieldset>

		<FileDrop
			accept={VIDEO_EXTENSIONS.join(',')}
			multiple={kind === 'series'}
			selected={rows.map((row) => row.file)}
			onchoose={choose}
		/>
		{#if notice}<p class="warning" role="alert">{notice}</p>{/if}

		{#if kind === 'film'}
			<div class="form-row">
				<label class="form-field">
					Titel
					<input type="text" bind:value={title} maxlength="150" />
				</label>
				<label class="form-field">
					Jahr (optional)
					<input type="number" bind:value={year} min="1870" max="2200" />
				</label>
			</div>
		{:else}
			<div class="form-row">
				<label class="form-field">
					Serientitel
					<input type="text" bind:value={seriesTitle} maxlength="150" />
				</label>
				<label class="form-field">
					Staffel
					<input type="number" bind:value={season} min="0" max="9999" />
				</label>
			</div>
			{#if rows.length}
				<ul class="plain-list episodes">
					{#each rows as row (row.file)}
						<li>
							<span class="file">{row.file.name} ({formatBytes(row.file.size)})</span>
							<label class="form-field">
								Folge
								<input type="number" bind:value={row.episode} min="0" max="9999" />
							</label>
							<label class="form-field">
								Titel (optional)
								<input type="text" bind:value={row.title} maxlength="150" />
							</label>
						</li>
					{/each}
				</ul>
			{/if}
		{/if}

		{#if targets.length}
			<div class="file-preview">
				{#each targets as target, index (index)}<div>{target}</div>{/each}
			</div>
		{/if}

		<p class="hint">
			H.264 und H.265 werden unverändert übernommen, andere Videoformate werden in H.265
			umgewandelt.
		</p>
		{#if error}<p class="warning" role="alert">{error}</p>{/if}
		<button type="submit" class="btn primary" disabled={!request || submitting}>Hochladen</button>
	</form>

	{#if uploads.ids.length}
		<section class="stack">
			<h2>In diesem Tab</h2>
			<p class="muted">
				Lass den Tab offen, bis alle Dateien übertragen sind. Alles Weitere zeigt die
				<a class="link" href={resolve('/pipeline')}>Pipeline</a>.
			</p>
			<UploadList />
		</section>
	{/if}
</div>

<style>
	form {
		display: flex;
		flex-direction: column;
		gap: 16px;
		max-width: 760px;
	}
	.kind {
		display: flex;
		gap: 20px;
	}
	.episodes {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.episodes li {
		display: grid;
		grid-template-columns: 90px minmax(0, 1fr);
		gap: 4px 12px;
	}
	.file {
		grid-column: 1 / -1;
		font: 12px var(--mono);
		overflow-wrap: anywhere;
	}
	button {
		align-self: flex-start;
	}
</style>
