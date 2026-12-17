<script lang="ts">
	import { page } from '$app/state';
	import QuestionnaireEditor from '$lib/components/QuestionnaireEditor.svelte';
	import * as m from '$lib/paraglide/messages';
	const groupId = $derived(page.url.searchParams.get('group') ?? '');
</script>

<svelte:head><title>{m.nav_questionnaires()} · {m.app_name()}</title></svelte:head>
{#key page.params.id}
	<QuestionnaireEditor id={page.params.id ?? null} {groupId} />
{/key}
