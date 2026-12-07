<!--
	A bar filled up to a fraction. The surrounding element places it and may change it with
	--meter-height, --meter-radius, --meter-color and --meter-transition.
-->
<script lang="ts">
	/** `fraction` runs from 0 to 1 */
	let { fraction }: { fraction: number } = $props();
</script>

<span class="meter"><span style:width="{fraction * 100}%"></span></span>

<style>
	.meter {
		display: block;
		height: var(--meter-height, 3px);
		overflow: hidden;
		background: var(--line);
		border-radius: var(--meter-radius, 0);
	}
	.meter span {
		display: block;
		height: 100%;
		background: var(--meter-color, var(--accent));
		transition: var(--meter-transition, none);
	}
</style>
