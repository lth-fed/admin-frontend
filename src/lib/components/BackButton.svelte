<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import * as m from '$lib/paraglide/messages';
	import { ArrowLeft } from '@lucide/svelte';

	let { href, icon = true }: { href: string; icon?: boolean } = $props();

	/** `from` is only set when we reached this page from another page of ours in this tab. */
	let cameFromApp = $state(false);
	afterNavigate((navigation) => {
		cameFromApp = navigation.from !== null;
	});

	/** Return through browser history when there is a page of ours behind us, else use the link. */
	function handleClick(event: MouseEvent): void {
		if (!cameFromApp || event.button !== 0) return;
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		history.back();
	}
</script>

<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- callers pass a resolved route -->
<a class="button-link secondary" {href} onclick={handleClick}>
	{#if icon}<ArrowLeft size={18} />{/if}
	{m.back()}
</a>
