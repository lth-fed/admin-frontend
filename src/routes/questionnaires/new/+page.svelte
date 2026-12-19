<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import QuestionnaireEditor from '$lib/components/QuestionnaireEditor.svelte';
	import * as m from '$lib/paraglide/messages';
	const activityId = $derived(page.url.searchParams.get('activity') ?? '');
	$effect(() => {
		if (!activityId) void goto(resolve('/questionnaires'), { replaceState: true });
	});
</script>

<svelte:head><title>{m.new_questionnaire()} · {m.app_name()}</title></svelte:head>
{#if activityId}
	<QuestionnaireEditor id={null} {activityId} />
{/if}
