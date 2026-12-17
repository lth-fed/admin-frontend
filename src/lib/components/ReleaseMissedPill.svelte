<script lang="ts">
	import type { AdminProduct } from '$lib/api/types';
	import { dateTime } from '$lib/i18n';
	import * as m from '$lib/paraglide/messages';
	import { TriangleAlert } from '@lucide/svelte';

	let { product }: { product: AdminProduct } = $props();
</script>

<span
	class="pill release-missed"
	title={m.release_missed_help({ time: dateTime(product.sales_start) })}>
	<TriangleAlert size={14} />
	{m.release_missed()}
</span>
