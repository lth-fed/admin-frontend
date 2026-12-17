<script lang="ts">
	import { page } from '$app/state';
	import QuestionnaireEditor from '$lib/components/QuestionnaireEditor.svelte';
	import * as m from '$lib/paraglide/messages';
	const groupId = $derived(page.url.searchParams.get('group') ?? '');
</script>

<svelte:head><title>{m.new_questionnaire()} · {m.app_name()}</title></svelte:head>
<QuestionnaireEditor id={null} {groupId} />
