<script lang="ts">
	import { resolve } from '$app/paths';
	import { getMe, listGroupProducts, listGroupTree } from '$lib/api/admin';
	import { frontendError } from '$lib/api/client';
	import type { AdminProduct, Group } from '$lib/api/types';
	import { administrableGroups, rememberActiveGroup, resolveActiveGroup } from '$lib/active-group';
	import ActiveGroupPicker from '$lib/components/ActiveGroupPicker.svelte';
	import { localize, sortByLocalizedName } from '$lib/i18n';
	import * as m from '$lib/paraglide/messages';
	import { Plus } from '@lucide/svelte';

	let groups = $state<Group[]>([]);
	let adminGroupIds = $state<string[]>([]);
	let groupId = $state('');
	let questionnaires = $state<AdminProduct[]>([]);
	let loading = $state(true);
	let loadingList = $state(false);
	let error = $state<string | null>(null);
	let token = 0;

	const administrable = $derived(administrableGroups(groups, adminGroupIds));
	const sorted = $derived(sortByLocalizedName(questionnaires, (product) => product.name));

	$effect(() => {
		void load();
	});
	$effect(() => {
		const id = groupId;
		void loadList(id);
	});

	async function load(): Promise<void> {
		try {
			const [me, tree] = await Promise.all([getMe(), listGroupTree()]);
			adminGroupIds = me.admin_group_ids;
			groups = tree;
			groupId = resolveActiveGroup('questionnaires', tree, me.admin_group_ids);
			rememberActiveGroup('questionnaires', groupId);
			if (!groupId) loading = false;
		} catch (cause) {
			error = frontendError(cause);
			loading = false;
		}
	}

	async function loadList(id: string): Promise<void> {
		const current = ++token;
		if (!id) {
			questionnaires = [];
			loadingList = false;
			return;
		}
		loadingList = true;
		try {
			const list = await listGroupProducts(id);
			if (current === token)
				questionnaires = list.filter((product) => product.kind === 'questionnaire');
		} catch (cause) {
			if (current === token) error = frontendError(cause);
		} finally {
			if (current === token) {
				loadingList = false;
				loading = false;
			}
		}
	}

	function selectGroup(id: string): void {
		groupId = id;
	}
</script>

<svelte:head><title>{m.nav_questionnaires()} · {m.app_name()}</title></svelte:head>

<header class="page-header">
	<div>
		<p class="eyebrow">{m.nav_questionnaires()}</p>
		<h1>{m.nav_questionnaires()}</h1>
		<p class="muted">{m.questionnaires_description()}</p>
	</div>
	<div class="toolbar">
		<ActiveGroupPicker
			pageKey="questionnaires"
			{groups}
			{adminGroupIds}
			value={groupId}
			onchange={selectGroup} />
		<a class="button-link" href="{resolve('/questionnaires/new')}?group={groupId}">
			<Plus size={17} />
			{m.new_questionnaire()}
		</a>
	</div>
</header>

{#if loading}
	<div class="center-stage">
		<div class="loader"></div>
		<p>{m.loading()}</p>
	</div>
{:else if administrable.length === 0}
	<p class="empty-state">{m.active_group_none()}</p>
{:else}
	<div class="stack">
		{#if error}<p class="error-banner" role="alert">{error}</p>{/if}
		{#if loadingList}
			<div class="center-stage"><div class="loader"></div></div>
		{:else if sorted.length === 0}
			<p class="empty-state">{m.empty()}</p>
		{:else}
			<ul class="list">
				{#each sorted as product (product.id)}
					<li>
						<div class="list-main">
							<strong>{localize(product.name, m.empty_product())}</strong>
							<span>{localize(product.description, '').trim() || m.empty()}</span>
						</div>
						<a
							class="button-link secondary"
							href="{resolve('/questionnaires/[id]', { id: product.id })}?group={groupId}">
							{m.edit()}
						</a>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
{/if}
