<!-- Something could not be loaded -->
<script lang="ts">
	let { message, onretry }: { message: string; onretry: () => void } = $props();
</script>

<div class="empty">
	<p class="warning">{message}</p>
	<button type="button" class="btn" onclick={onretry}>Erneut versuchen</button>
</div>
