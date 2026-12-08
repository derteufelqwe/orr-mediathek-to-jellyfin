<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { pipeline } from '#lib/client/pipeline.svelte.ts';
	import { status } from '#lib/client/status.svelte.ts';
	import Icon from './Icon.svelte';

	const waiting = $derived(pipeline.counts.active + pipeline.counts.queued);
	const path = $derived(page.url.pathname);
	/** A title's page belongs to the search it was found with */
	const links = $derived([
		{ href: resolve('/'), label: 'Start', current: path === resolve('/') },
		{
			href: resolve('/suche'),
			label: 'Mediathek',
			current: path === resolve('/suche') || path.startsWith(`${resolve('/')}titel/`)
		},
		{ href: resolve('/hochladen'), label: 'Hochladen', current: path === resolve('/hochladen') },
		{
			href: resolve('/pipeline'),
			label: 'Pipeline',
			current: path === resolve('/pipeline'),
			badge: waiting
		}
	]);

	const jellyfin = $derived.by(() => {
		const current = status.current?.jellyfin;
		if (!current) return null;
		if (!current.configured) return { tone: 'off', text: 'Jellyfin nicht eingerichtet' };
		return current.connected
			? { tone: 'ok', text: 'Jellyfin verbunden' }
			: { tone: 'bad', text: 'Jellyfin nicht erreichbar' };
	});
</script>

<header>
	<div class="bar">
		<a class="brand" href={resolve('/')}>
			<span class="mark"><Icon name="download" size={22} /></span>
			Mediathek-Loader
		</a>
		<nav aria-label="Hauptnavigation">
			<!-- The addresses are resolved above -->
			<!-- eslint-disable svelte/no-navigation-without-resolve -->
			{#each links as link (link.href)}
				<a href={link.href} aria-current={link.current ? 'page' : undefined}>
					{link.label}{#if link.badge}<span class="badge num">{link.badge}</span>{/if}
				</a>
			{/each}
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		</nav>
		<span class="info">
			{#if !pipeline.connected}
				<span class="dot bad"></span>Verbindung zum Server wird aufgebaut
			{:else if jellyfin}
				<span class="dot {jellyfin.tone}"></span>{jellyfin.text}
			{/if}
		</span>
	</div>
</header>

<style>
	header {
		position: sticky;
		top: 0;
		z-index: 10;
		background: var(--surface);
		border-bottom: 1px solid var(--line);
	}
	.bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 24px;
		max-width: calc(var(--content) + 2 * var(--gutter));
		margin-inline: auto;
		padding: 10px var(--gutter);
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 8px;
		font: 700 19px var(--display);
	}
	.mark {
		display: flex;
		color: var(--accent);
	}
	nav {
		display: flex;
		gap: 4px;
	}
	nav a {
		padding: 5px 12px;
		color: var(--muted);
		border-radius: 6px;
	}
	nav a:hover {
		color: var(--text);
	}
	nav a[aria-current='page'] {
		color: var(--text);
		background: var(--raised);
	}
	.badge {
		display: inline-block;
		min-width: 18px;
		margin-left: 6px;
		padding: 0 5px;
		font-size: 12px;
		font-weight: 700;
		text-align: center;
		color: var(--on-accent);
		background: var(--accent);
		border-radius: 9px;
	}
	.info {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-left: auto;
		font-size: 13px;
		color: var(--muted);
	}
	.dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--muted);
	}
	.dot.off {
		background: var(--muted);
	}
	.dot.ok {
		background: var(--ok);
	}
	.dot.bad {
		background: var(--bad);
	}
	@media (max-width: 700px) {
		.info {
			display: none;
		}
	}
</style>
