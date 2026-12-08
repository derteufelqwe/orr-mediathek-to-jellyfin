<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import { api } from '#lib/client/api.ts';
	import type { SeriesScope } from '#lib/client/dialogs.svelte.ts';
	import { episodeCount, qualityLabel, seasonCount, seasonLabel } from '#lib/client/labels.ts';
	import { pipeline } from '#lib/client/pipeline.svelte.ts';
	import { status } from '#lib/client/status.svelte.ts';
	import { toast } from '#lib/client/toast.svelte.ts';
	import { errorMessage } from '#lib/shared/errors.ts';
	import { approxBytes, count } from '#lib/shared/format.ts';
	import { MAX_BATCH_LABEL_LENGTH } from '#lib/shared/limits.ts';
	import { DEFAULT_PATTERN, planSeries, safeName } from '#lib/shared/naming.ts';
	import {
		estimateBytes,
		QUALITY_PREFERENCES,
		type QualityPreference
	} from '#lib/shared/quality.ts';
	import { allEpisodes, numberedSeasons } from '#lib/shared/seasons.ts';
	import type { AudioTrack, SeriesDetail, SeriesNaming } from '#lib/shared/types.ts';
	import ChoicePicker from './ChoicePicker.svelte';
	import Dialog from './Dialog.svelte';
	import ErrorRetry from './ErrorRetry.svelte';
	import FilePlanPreview from './FilePlanPreview.svelte';
	import SeriesNamingFields from './SeriesNamingFields.svelte';
	import SeriesScopePicker from './SeriesScopePicker.svelte';
	import TrackFields from './TrackFields.svelte';

	interface Props {
		seriesId: string;
		scope: SeriesScope;
		onqueued: () => void;
		onclose: () => void;
	}

	/** The parent recreates this component for every request, so the form starts from the props */
	let { seriesId, scope, onqueued, onclose }: Props = $props();

	// svelte-ignore state_referenced_locally
	const initialScope = scope;

	let detail = $state.raw<SeriesDetail | null>(null);
	let loadError = $state('');

	let scopeKind = $state(initialScope.kind);
	const chosenSeasons = new SvelteSet<number | null>();
	let quality = $state<QualityPreference>('best');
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
			loadError = errorMessage(error);
		}
	}
	void load();

	const everyEpisode = $derived(allEpisodes(detail?.seasons ?? []));
	const numbered = $derived(numberedSeasons(detail?.seasons ?? []).length);
	const picked = new Set(initialScope.kind === 'picked' ? initialScope.episodeIds : []);
	const episodes = $derived(
		everyEpisode.filter((episode) => {
			if (scopeKind === 'all') return true;
			if (scopeKind === 'picked') return picked.has(episode.id);
			return chosenSeasons.has(episode.season);
		})
	);
	const plan = $derived(
		planSeries(episodes, naming, status.folders, {
			library: pipeline.library,
			pending: pipeline.pending
		})
	);
	const seconds = $derived(
		plan.selected.reduce((sum, row) => sum + (row.episode.durationSeconds ?? 0), 0)
	);
	const size = (preference: QualityPreference) => approxBytes(estimateBytes(preference, seconds));
	const choices = $derived(
		QUALITY_PREFERENCES.map((id) => ({ id, label: qualityLabel(id), hint: size(id) }))
	);
	const present = $derived(episodes.filter((episode) => pipeline.library.has(episode.id)).length);
	const hasDescription = $derived(everyEpisode.some((episode) => episode.hasAudioDescription));
	const withoutDescription = $derived(
		audio === 'ad' ? plan.selected.filter((row) => !row.episode.hasAudioDescription).length : 0
	);

	/** How the queue names this group of downloads */
	function batchLabel(): string {
		let what = 'ganze Serie';
		if (scopeKind === 'picked') what = 'Auswahl';
		else if (scopeKind === 'seasons') {
			what = (detail?.seasons ?? [])
				.filter((season) => chosenSeasons.has(season.number))
				.map((season) => seasonLabel(season.number))
				.join(', ');
		}
		return `${naming.seriesTitle}, ${what}`.slice(0, MAX_BATCH_LABEL_LENGTH);
	}

	async function submit() {
		const { added } = await api.queueDownload({
			kind: 'series',
			seriesId,
			episodeIds: plan.selected.map((row) => row.episode.id),
			label: batchLabel(),
			naming: $state.snapshot(naming),
			options: { quality, audio, subtitles, writeNfo }
		});
		toast.show(`${episodeCount(added)} zur Warteschlange hinzugefügt`);
		onqueued();
	}
</script>

<Dialog
	title={detail?.series.title ?? 'Serie herunterladen'}
	item={detail?.series}
	ready={!plan.problem && plan.selected.length > 0}
	submitLabel={plan.selected.length
		? `${episodeCount(plan.selected.length)} zur Warteschlange hinzufügen`
		: 'Nichts zu laden'}
	onsubmit={submit}
	{onclose}
>
	{#snippet meta()}
		{#if detail}
			{#if numbered}<span>{seasonCount(numbered)}</span>{/if}
			<span>{episodeCount(everyEpisode.length)}</span>
			{#if detail.series.channel}<span>{detail.series.channel}</span>{/if}
		{/if}
	{/snippet}

	{#if loadError}
		<ErrorRetry message={loadError} onretry={load} />
	{:else if !detail}
		<p class="muted" role="status">Folgen werden geladen. Bei langen Serien dauert das etwas.</p>
	{:else}
		<SeriesScopePicker
			seasons={detail.seasons}
			pickedCount={picked.size}
			bind:kind={scopeKind}
			chosen={chosenSeasons}
		/>

		<div class="stack">
			<ChoicePicker legend="Qualität" {choices} bind:value={quality} />
			<p class="meta">
				Fehlt einer Folge diese Auflösung, wird die nächstliegende geladen. Größen sind geschätzt.
			</p>
		</div>

		<TrackFields bind:audio bind:subtitles {hasDescription} />
		{#if withoutDescription}
			<p class="warning">
				{count(withoutDescription, 'Folge hat', 'Folgen haben')} keine Audiodeskription und
				{withoutDescription === 1 ? 'wird' : 'werden'} fehlschlagen.
			</p>
		{/if}

		<SeriesNamingFields bind:naming presentCount={present} />

		<details class="form-section" open>
			<summary>Metadaten</summary>
			<div class="stack">
				<label class="form-field">
					Serientitel<input type="text" bind:value={naming.seriesTitle} />
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={writeNfo} />
					NFO-Dateien und Poster speichern (tvshow.nfo und je Folge)
				</label>
			</div>
		</details>

		<FilePlanPreview
			{plan}
			directory={status.fullPath(`${status.folders.shows}/${naming.seriesFolder}`)}
		/>
	{/if}

	{#snippet summary()}
		{#if plan.selected.length}
			<span class="meta num total" role="status">Zusammen {size(quality)}</span>
		{/if}
	{/snippet}
</Dialog>

<style>
	.total {
		margin-right: auto;
	}
</style>
