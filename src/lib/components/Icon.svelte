<script lang="ts" module>
	const PATHS = {
		download: 'M12 4v12m-5-5 5 5 5-5M5 21h14',
		upload: 'M12 16V4m-5 5 5-5 5 5M5 21h14',
		check: 'M5 12.5 10 17.5 19 7',
		search: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zm9 16-4-4',
		close: 'M6 6l12 12M18 6 6 18',
		pause: 'M9 5v14M15 5v14',
		resume: 'M8 5l11 7-11 7z',
		retry: 'M4 12a8 8 0 1 1 2.5 5.8M4 19v-5h5',
		grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01'
	};
	export type IconName = keyof typeof PATHS;
</script>

<script lang="ts">
	let { name, size = 18 }: { name: IconName; size?: number } = $props();
</script>

<svg
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width="2.4"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
>
	<path d={PATHS[name]} />
</svg>
