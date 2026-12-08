<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import '../app.css';
	import { pipeline } from '#lib/client/pipeline.svelte.ts';
	import { status } from '#lib/client/status.svelte.ts';
	import { uploads } from '#lib/client/uploads.svelte.ts';
	import DownloadDialogs from '#lib/components/DownloadDialogs.svelte';
	import Toast from '#lib/components/Toast.svelte';
	import TopBar from '#lib/components/TopBar.svelte';

	let { children } = $props();

	// Here rather than on the upload page: uploads go on while other pages are open
	$effect(() => {
		const snapshot = pipeline.snapshot;
		untrack(() => uploads.sync(snapshot));
	});

	onMount(() => {
		const disconnect = pipeline.connect();
		const stopWatching = status.watch();
		return () => {
			disconnect();
			stopWatching();
		};
	});
</script>

<svelte:window
	onbeforeunload={(event) => {
		if (uploads.holding.size) event.preventDefault();
	}}
/>

<svelte:head>
	<title>Mediathek-Loader</title>
</svelte:head>

<TopBar />
<main>{@render children()}</main>
<DownloadDialogs />
<Toast />

<style>
	main {
		padding-bottom: 64px;
	}
</style>
