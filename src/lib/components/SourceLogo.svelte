<!--
	Says which Mediathek a title comes from. The wordmarks are the public domain text logos
	from Wikimedia Commons; they remain trademarks of ZDF and ARD.
-->
<script lang="ts">
	import { SOURCES, type SourceId } from '#lib/shared/sources.ts';

	let { source, size = 16 }: { source: SourceId; size?: number } = $props();
</script>

<span
	class="logo {source}"
	style:height="{size}px"
	role="img"
	aria-label={SOURCES[source].name}
	title={SOURCES[source].name}
>
	{#if source === 'zdf'}
		<svg viewBox="496 -272 503 300" aria-hidden="true">
			<path
				fill="#fa7d19"
				d="M950.2-164.8H999V-188h-58.7c-31.6,0-44.6,17.7-44.6,45.4l0,2.7c-5.3-32.6-24.7-48.1-60.2-48.1H776c-24-48-73.5-81-130.9-81C564.5-269,499-203.5,499-122.8c0,80.7,65.5,146.1,146.1,146.1c57,0,106.3-32.5,130.4-80h60.7c14.5,0,27.6-0.9,40.9-11.5c9.6-7.6,15.6-18.4,18.4-32.5v43.8h27.8l0-51.5h65.7v-22.9h-65.8l0.4-9.3C923.7-155.7,928.3-164.8,950.2-164.8z M834.9-79.9h-30.7v-84.9h30.7c24.1,0,32.8,10.3,32.8,42.5C867.7-90.2,859.1-79.9,834.9-79.9z"
			/>
			<path
				fill="#fff"
				d="M709.8-133.7H728c14.4,0,22.9-2.9,22.9-15.1c0-12.6-8.5-16.1-23.3-16.1h-61.5v-23.1h71.6c36.3,0,41.5,25.4,41.5,39.6c0,15.1-6.2,39-41.5,39h-17.6c-22,0-26.7,7.9-26.7,23v7h82.2V-57H665.3v-32.5C665.3-117.3,678.3-133.7,709.8-133.7z"
			/>
		</svg>
	{:else}
		<svg viewBox="0 0 233 107" aria-hidden="true">
			<path
				fill="#fff"
				d="m136 84a53 53 0 1 0 0-61l8 5a44 44 0 1 1 0 51m-82-42h7c6 0 8 2 8 7s-3 7-8 7h-7m16 7c6-3 10-7 10-14 0-10-7-15-18-15h-18v49h10v-19h6l11 19h11m-73-18 6-22 7 22zm13-31h-12l-17 49h10l3-10h19l3 10h11m60-41h5c10 0 15 6 15 17s-5 16-15 16h-5m-10 8h14c17 0 26-8 26-25 0-16-8-24-24-24h-16m100 41v-44l-45 16v11l15-5v32"
			/>
		</svg>
	{/if}
</span>

<style>
	.logo {
		display: inline-flex;
		flex: none;
		/* Padding in proportion to the height */
		box-sizing: content-box;
		padding: 2px 5px;
		border-radius: 4px;
		vertical-align: middle;
		align-self: center;
	}
	.zdf {
		background: #0d1118;
	}
	.ard {
		background: #003480;
	}
	svg {
		display: block;
		height: 100%;
		width: auto;
	}
</style>
