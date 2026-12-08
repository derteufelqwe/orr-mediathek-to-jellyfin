<script lang="ts">
	import { api } from '#lib/client/api.ts';
	import { toast } from '#lib/client/toast.svelte.ts';
	import { uploads } from '#lib/client/uploads.svelte.ts';
	import type { Job, JobAction } from '#lib/shared/types.ts';
	import { jobTitle } from '#lib/shared/units.ts';
	import Icon, { type IconName } from './Icon.svelte';

	let { job }: { job: Job } = $props();

	interface Action {
		icon: IconName;
		label: string;
		run: () => Promise<unknown>;
	}

	const actions = $derived.by((): Action[] => {
		const remove = (label: string): Action => ({
			icon: 'close',
			label,
			run: () => api.removeJob(job.id)
		});
		const act = (action: JobAction, icon: IconName, label: string): Action => ({
			icon,
			label,
			run: () => api.jobAction(job.id, action)
		});
		switch (job.state) {
			case 'active': {
				if (job.stage === 'upload') return [remove('Abbrechen')];
				const label = job.resumable ? 'Pausieren' : 'Pausieren (beginnt danach von vorn)';
				return [act('pause', 'pause', label), remove('Abbrechen')];
			}
			case 'paused':
				return [act('resume', 'resume', 'Fortsetzen'), remove('Abbrechen')];
			case 'failed': {
				// An upload can only be repeated by the tab that still has the file
				const repeatable = job.stage !== 'upload' || uploads.holding.has(job.id);
				const retry = repeatable ? [act('retry', 'retry', 'Erneut versuchen')] : [];
				return [...retry, remove('Entfernen')];
			}
			default:
				return [remove('Entfernen')];
		}
	});
</script>

<div>
	{#each actions as action (action.icon)}
		<button
			type="button"
			class="icon-button"
			onclick={() => toast.guard(action.run)}
			title={action.label}
			aria-label="{action.label}: {jobTitle(job)}"
		>
			<Icon name={action.icon} />
		</button>
	{/each}
</div>

<style>
	div {
		display: flex;
		justify-content: flex-end;
		gap: 2px;
	}
</style>
