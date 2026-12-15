<script lang="ts">
	import { frontendError } from '$lib/api/client';
	import { listGroupLinks, saveGroupLinks } from '$lib/api/admin';
	import type { PutGroupLink } from '$lib/api/types';
	import type { Localized } from '$lib/i18n';
	import * as m from '$lib/paraglide/messages';
	import { toasts } from '$lib/toasts.svelte';
	import LocalizedField from '$lib/components/LocalizedField.svelte';

	let { groupId, canEdit }: { groupId: string; canEdit: boolean } = $props();

	let links = $state<PutGroupLink[]>([]);
	let loading = $state(true);
	let saving = $state(false);
	let error = $state<string | null>(null);
	let requestToken = 0;

	$effect(() => {
		const id = groupId;
		void load(id);
	});

	async function load(id: string): Promise<void> {
		const token = ++requestToken;
		loading = true;
		try {
			const rows = await listGroupLinks(id);
			if (token !== requestToken) return;
			links = rows.map((row) => ({ name: row.name, link: row.link }));
			error = null;
		} catch (cause) {
			if (token !== requestToken) return;
			error = frontendError(cause);
		} finally {
			if (token === requestToken) loading = false;
		}
	}

	function updateName(index: number, name: Localized): void {
		links = links.with(index, { ...links[index], name });
	}

	function addLink(): void {
		links = [...links, { name: { sv: '', en: '' }, link: '' }];
	}

	function removeLink(index: number): void {
		links = links.filter((_, current) => current !== index);
	}

	async function save(): Promise<void> {
		saving = true;
		error = null;
		try {
			await saveGroupLinks(groupId, links);
			toasts.show('success', m.backend_success());
			await load(groupId);
		} catch (cause) {
			error = frontendError(cause);
		} finally {
			saving = false;
		}
	}
</script>

<section class="card card-pad stack">
	<div>
		<h2 class="section-title">{m.group_links()}</h2>
		<p class="muted">{m.group_links_help()}</p>
	</div>
	{#if error}<p class="error-banner" role="alert">{error}</p>{/if}
	{#if loading}
		<div class="center-stage"><div class="loader"></div></div>
	{:else}
		{#if links.length === 0}
			<p class="empty-state">{m.group_links_empty()}</p>
		{/if}
		{#each links as link, index (index)}
			<div class="grid-2 link-row">
				<LocalizedField
					value={link.name}
					labelSv={m.name_sv()}
					labelEn={m.name_en()}
					required
					onchange={(name) => updateName(index, name)} />
				<label class="field">
					<span>{m.group_link_url()}</span>
					<input
						type="text"
						bind:value={link.link}
						placeholder="https://… / tel:+46…"
						disabled={!canEdit} />
				</label>
				{#if canEdit}
					<button
						class="button-link secondary danger-button compact"
						type="button"
						onclick={() => removeLink(index)}>{m.delete()}</button>
				{/if}
			</div>
		{/each}
		{#if canEdit}
			<div class="toolbar">
				<button class="button-link secondary" type="button" onclick={addLink}
					>{m.group_links_add()}</button>
				<button class="button-link" type="button" disabled={saving} onclick={() => void save()}
					>{saving ? m.saving() : m.save()}</button>
			</div>
		{/if}
	{/if}
</section>
