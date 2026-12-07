<script lang="ts">
	import { onMount } from 'svelte';
	import '../app.css';
	import { queue } from '#lib/client/queue.svelte.ts';
	import { status } from '#lib/client/status.svelte.ts';
	import DownloadDialogs from '#lib/components/DownloadDialogs.svelte';
	import Toast from '#lib/components/Toast.svelte';
	import TopBar from '#lib/components/TopBar.svelte';

	let { children } = $props();

	onMount(() => {
		const disconnect = queue.connect();
		const stopWatching = status.watch();
		return () => {
			disconnect();
			stopWatching();
		};
	});
</script>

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
