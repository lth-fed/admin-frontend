<script lang="ts">
	import { page } from '$app/state';
	import QuestionnaireEditor from '$lib/components/QuestionnaireEditor.svelte';
	import QuestionnaireResults from '$lib/components/QuestionnaireResults.svelte';
	import * as m from '$lib/paraglide/messages';
	const id = $derived(page.params.id ?? '');
	const editing = $derived(page.url.searchParams.get('edit') === '1');
	const activityId = $derived(page.url.searchParams.get('activity') ?? '');
	const groupId = $derived(page.url.searchParams.get('group') ?? '');
</script>

<svelte:head><title>{m.nav_questionnaires()} · {m.app_name()}</title></svelte:head>
{#key `${id}:${editing}:${activityId}`}
	{#if editing}
		<QuestionnaireEditor {id} {activityId} {groupId} />
	{:else}
		<QuestionnaireResults {id} {activityId} {groupId} />
	{/if}
{/key}
