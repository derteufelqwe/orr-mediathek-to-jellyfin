<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
</script>

<div class="page">
	<div class="empty">
		<p>{page.error?.message}</p>
		<a class="btn" href={resolve('/suche')}>Zur Suche</a>
	</div>
</div>
