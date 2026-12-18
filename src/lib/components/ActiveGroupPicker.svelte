<script lang="ts">
	import type { Group } from '$lib/api/types';
	import SearchSelect from '$lib/components/SearchSelect.svelte';
	import { administrableGroups, rememberActiveGroup } from '$lib/active-group';
	import { localize } from '$lib/i18n';
	import * as m from '$lib/paraglide/messages';

	let {
		pageKey,
		groups,
		adminGroupIds,
		value,
		label = m.active_group(),
		onchange
	}: {
		/** Page identity used to remember the selection, e.g. `products` or `stock`. */
		pageKey: string;
		groups: Group[];
		adminGroupIds: string[];
		value: string;
		label?: string;
		onchange: (groupId: string) => void;
	} = $props();

	const options = $derived(
		administrableGroups(groups, adminGroupIds).map((group) => ({
			id: group.id,
			label: `${group.path} · ${localize(group.name, group.path)}`
		}))
	);

	function select(groupId: string): void {
		if (!groupId) return;
		rememberActiveGroup(pageKey, groupId);
		onchange(groupId);
	}
</script>

<div class="active-group-picker">
	<SearchSelect
		{label}
		{value}
		{options}
		disabled={options.length === 0}
		placeholder={m.active_group_none()}
		onchange={select} />
</div>

<style>
	.active-group-picker {
		min-width: 15rem;
	}
</style>
