<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import { api } from '#lib/client/api.ts';
	import type { SeriesScope } from '#lib/client/dialogs.svelte.ts';
	import { seasonLabel } from '#lib/client/labels.ts';
	import { queue } from '#lib/client/queue.svelte.ts';
	import { status } from '#lib/client/status.svelte.ts';
	import { toast } from '#lib/client/toast.svelte.ts';
	import { count, formatBytes } from '#lib/shared/format.ts';
	import { DEFAULT_PATTERN, PATTERN_TOKENS, planSeries, safeName } from '#lib/shared/naming.ts';
	import type { AudioTrack, SeriesDetail, SeriesNaming } from '#lib/shared/types.ts';
	import Dialog from './Dialog.svelte';
	import ChoicePicker from './ChoicePicker.svelte';

	interface Props {
		seriesId: string;
		scope: SeriesScope;
		onclose: () => void;
		onqueued?: () => void;
	}

	/** The parent recreates this component for every request, so the form starts from the props */
	let { seriesId, scope, onclose, onqueued }: Props = $props();

	// svelte-ignore state_referenced_locally
	const initialScope = scope;

	/**
	 * Typical average bit rates of the sites' streams in bits per second. Real sizes are only
	 * known per episode, so the dialog calls its numbers estimates.
	 */
	const BIT_RATES = { best: 5_300_000, '1080p': 5_300_000, '720p': 2_600_000, '360p': 560_000 };
	type Preference = keyof typeof BIT_RATES;

	let detail = $state.raw<SeriesDetail | null>(null);
	let loadError = $state('');
	let submitError = $state('');
	let submitting = $state(false);

	let scopeKind = $state(initialScope.kind);
	const chosenSeasons = new SvelteSet<number | null>();
	let quality = $state('best');
	let audio = $state<AudioTrack>('main');
	let subtitles = $state(true);
	let writeNfo = $state(true);
	let naming = $state<SeriesNaming>({
		seriesTitle: '',
		seriesFolder: '',
		pattern: DEFAULT_PATTERN,
		seasonFolders: true,
		skipExisting: true
	});
	let patternInput = $state<HTMLInputElement>();

	async function load() {
		loadError = '';
		try {
			const result = await api.detail(seriesId);
			if (result.kind !== 'series') throw new Error('Das ist keine Serie.');
			naming.seriesTitle = result.series.title;
			naming.seriesFolder = safeName(result.series.title);
			const preselected =
				initialScope.kind === 'seasons'
					? initialScope.seasons
					: result.seasons.map((season) => season.number);
			preselected.forEach((number) => chosenSeasons.add(number));
			detail = result;
		} catch (error) {
			loadError = error instanceof Error ? error.message : String(error);
		}
	}
	void load();

	const allEpisodes = $derived(detail?.seasons.flatMap((season) => season.episodes) ?? []);
	/** Without the group of episodes that have no number */
	const seasonCount = $derived(
		detail?.seasons.filter((season) => season.number !== null).length ?? 0
	);
	const picked = new Set(initialScope.kind === 'picked' ? initialScope.episodeIds : []);
	const episodes = $derived(
		allEpisodes.filter((episode) => {
			if (scopeKind === 'all') return true;
			if (scopeKind === 'picked') return picked.has(episode.id);
			return chosenSeasons.has(episode.season);
		})
	);
	const plan = $derived(
		planSeries(episodes, naming, status.folders, {
			library: queue.library,
			pending: queue.pending
		})
	);
	const seconds = $derived(
		plan.selected.reduce((sum, row) => sum + (row.episode.durationSeconds ?? 0), 0)
	);
	const size = (preference: Preference) => formatBytes((BIT_RATES[preference] / 8) * seconds);
	const choices = $derived(
		(Object.keys(BIT_RATES) as Preference[]).map((id) => ({
			id,
			label: id === 'best' ? 'Beste' : id,
			hint: `ca. ${size(id)}`
		}))
	);
	const present = $derived(episodes.filter((episode) => queue.library.has(episode.id)).length);
	const hasDescription = $derived(allEpisodes.some((episode) => episode.hasAudioDescription));
	const withoutDescription = $derived(
		audio === 'ad' ? plan.selected.filter((row) => !row.episode.hasAudioDescription).length : 0
	);
	const ready = $derived(!plan.problem && plan.selected.length > 0 && !submitting);

	function toggleSeason(number: number | null, checked: boolean) {
		if (checked) chosenSeasons.add(number);
		else chosenSeasons.delete(number);
		scopeKind = 'seasons';
	}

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

	function label(): string {
		if (scopeKind === 'all') return `${naming.seriesTitle}, ganze Serie`;
		if (scopeKind === 'picked') return `${naming.seriesTitle}, Auswahl`;
		const names = detail?.seasons
			.filter((season) => chosenSeasons.has(season.number))
			.map((season) => seasonLabel(season.number));
		return `${naming.seriesTitle}, ${names?.join(', ')}`.slice(0, 200);
	}

	async function submit() {
		if (!ready) return;
		submitting = true;
		submitError = '';
		try {
			const { added } = await api.queueDownload({
				kind: 'series',
				seriesId,
				episodeIds: plan.selected.map((row) => row.episode.id),
				label: label(),
				naming: $state.snapshot(naming),
				options: { quality, audio, subtitles, writeNfo }
			});
			toast.show(`${count(added, 'Folge', 'Folgen')} zur Warteschlange hinzugefügt`);
			onqueued?.();
			onclose();
		} catch (error) {
			submitError = error instanceof Error ? error.message : String(error);
			submitting = false;
		}
	}
</script>

<Dialog
	title={detail?.series.title ?? 'Serie herunterladen'}
	item={detail?.series}
	{onclose}
	onsubmit={submit}
>
	{#snippet meta()}
		{#if detail}
			{#if seasonCount}<span>{count(seasonCount, 'Staffel', 'Staffeln')}</span>{/if}
			<span>{count(allEpisodes.length, 'Folge', 'Folgen')}</span>
			{#if detail.series.channel}<span>{detail.series.channel}</span>{/if}
		{/if}
	{/snippet}

	{#if loadError}
		<div class="empty">
			<p class="warning">{loadError}</p>
			<button type="button" class="btn" onclick={load}>Erneut versuchen</button>
		</div>
	{:else if !detail}
		<p class="muted" role="status">Folgen werden geladen. Bei langen Serien dauert das etwas.</p>
	{:else}
		<fieldset>
			<legend>Umfang</legend>
			<div class="stack">
				<label class="check">
					<input type="radio" value="all" bind:group={scopeKind} />
					Ganze Serie ({count(allEpisodes.length, 'Folge', 'Folgen')})
				</label>
				<label class="check">
					<input type="radio" value="seasons" bind:group={scopeKind} />Einzelne Staffeln
				</label>
				{#if scopeKind === 'seasons'}
					<div class="seasons">
						{#each detail.seasons as season (season.number)}
							<label class="check">
								<input
									type="checkbox"
									checked={chosenSeasons.has(season.number)}
									onchange={(event) => toggleSeason(season.number, event.currentTarget.checked)}
								/>
								{seasonLabel(season.number)} ({season.episodes.length})
							</label>
						{/each}
					</div>
				{/if}
				{#if picked.size}
					<label class="check">
						<input type="radio" value="picked" bind:group={scopeKind} />
						Ausgewählte Folgen ({picked.size})
					</label>
				{/if}
			</div>
		</fieldset>

		<div class="stack">
			<ChoicePicker legend="Qualität" {choices} bind:value={quality} />
			<p class="meta">
				Fehlt einer Folge diese Auflösung, wird die nächstliegende geladen. Größen sind geschätzt.
			</p>
		</div>

		<div class="two">
			<label class="field">
				Tonspur
				<select bind:value={audio}>
					<option value="main">Deutsch</option>
					{#if hasDescription}<option value="ad">Deutsch mit Audiodeskription</option>{/if}
				</select>
			</label>
			<label class="check subtitle-check">
				<input type="checkbox" bind:checked={subtitles} />Untertitel als .srt speichern
			</label>
		</div>
		{#if withoutDescription}
			<p class="warning">
				{count(withoutDescription, 'Folge hat', 'Folgen haben')} keine Audiodeskription und
				{withoutDescription === 1 ? 'wird' : 'werden'} fehlschlagen.
			</p>
		{/if}

		<label class="field">
			Serienordner (unter {status.folders.shows})
			<input type="text" bind:value={naming.seriesFolder} />
		</label>
		<div class="stack">
			<label class="field">
				Dateinamen-Schema
				<input type="text" bind:value={naming.pattern} bind:this={patternInput} />
			</label>
			<div class="chips">
				{#each PATTERN_TOKENS as token (token)}
					<button type="button" onclick={() => insertToken(token)} title="Einfügen">{token}</button>
				{/each}
			</div>
			<label class="check">
				<input type="checkbox" bind:checked={naming.seasonFolders} />Unterordner je Staffel (Season
				01)
			</label>
			<label class="check">
				<input type="checkbox" bind:checked={naming.skipExisting} />
				Folgen überspringen, die schon in Jellyfin sind ({present})
			</label>
		</div>

		<details open>
			<summary>Metadaten</summary>
			<div class="stack">
				<label class="field">
					Serientitel<input type="text" bind:value={naming.seriesTitle} />
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={writeNfo} />
					NFO-Dateien und Poster speichern (tvshow.nfo und je Folge)
				</label>
			</div>
		</details>

		<div class="stack">
			<h3>Dateien</h3>
			<p class="meta path">
				in {status.fullPath(`${status.folders.shows}/${naming.seriesFolder}`)}
			</p>
			{#if plan.problem}<p class="warning">{plan.problem}</p>{/if}
			<ul class="preview">
				{#each plan.rows as row (row.episode.id)}
					<li class:skipped={row.skipped}>
						{#if row.skipped}<s>{row.file}</s>{:else}{row.file}{/if}
						{#if row.note}<em>{row.note}</em>{/if}
					</li>
				{:else}
					<li class="skipped">Wähle mindestens eine Staffel.</li>
				{/each}
			</ul>
		</div>
	{/if}

	{#snippet footer()}
		{#if submitError}
			<p class="warning total" role="alert">{submitError}</p>
		{:else if plan.selected.length}
			<span class="meta num total" role="status">Zusammen ca. {size(quality as Preference)}</span>
		{/if}
		<button type="button" class="btn" onclick={onclose}>Abbrechen</button>
		<button type="submit" class="btn primary" disabled={!ready}>
			{plan.selected.length
				? `${count(plan.selected.length, 'Folge', 'Folgen')} zur Warteschlange hinzufügen`
				: 'Nichts zu laden'}
		</button>
	{/snippet}
</Dialog>

<style>
	.seasons {
		display: flex;
		flex-wrap: wrap;
		gap: 8px 20px;
		padding-left: 24px;
	}
	.subtitle-check {
		padding-bottom: 9px;
	}
	ul {
		flex: none;
		max-height: 180px;
		margin: 0;
		overflow-y: auto;
		list-style: none;
	}
	.skipped {
		color: var(--muted);
	}
	em {
		margin-left: 8px;
		font-family: var(--body);
		font-style: normal;
		color: var(--warn);
	}
	.path {
		overflow-wrap: anywhere;
	}
	.total {
		margin-right: auto;
	}
</style>
