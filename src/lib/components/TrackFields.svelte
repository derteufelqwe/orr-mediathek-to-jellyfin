<!-- Choice of the audio track and of subtitles, as a row of a download form -->
<script lang="ts">
	import type { AudioTrack } from '#lib/shared/types.ts';

	interface Props {
		audio: AudioTrack;
		subtitles: boolean;
		/** Name of the track without audio description */
		mainLabel?: string;
		hasDescription: boolean;
		hasSubtitles?: boolean;
		/** While it is not known yet what there is to choose */
		audioDisabled?: boolean;
		subtitlesDisabled?: boolean;
	}

	let {
		audio = $bindable(),
		subtitles = $bindable(),
		mainLabel = 'Deutsch',
		hasDescription,
		hasSubtitles = true,
		audioDisabled = false,
		subtitlesDisabled = false
	}: Props = $props();
</script>

<div class="form-row">
	<label class="form-field">
		Tonspur
		<select bind:value={audio} disabled={audioDisabled}>
			<option value="main">{mainLabel}</option>
			{#if hasDescription}<option value="ad">Deutsch mit Audiodeskription</option>{/if}
		</select>
	</label>
	<label class="check subtitle-check">
		<input type="checkbox" bind:checked={subtitles} disabled={subtitlesDisabled} />
		{hasSubtitles ? 'Untertitel als .srt speichern' : 'Keine Untertitel verfügbar'}
	</label>
</div>

<style>
	/* Level with the text in the select next to it */
	.subtitle-check {
		padding-bottom: 9px;
	}
</style>
