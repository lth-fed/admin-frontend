<script lang="ts">
	import type { AdminUser } from '$lib/api/types';
	import SearchSelect from '$lib/components/SearchSelect.svelte';
	import { noAutofill } from '$lib/no-autofill';
	import * as m from '$lib/paraglide/messages';
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';

	type UserOption = { id: string; label: string; user: AdminUser; createUserId?: string };
	let {
		title,
		count,
		items,
		suggestions = [],
		allowEmailInvite = false,
		allowLuId = false,
		readonly = false,
		showAdd = true,
		addLabel = m.user_id(),
		addText = m.add(),
		removeText = m.remove(),
		onadd,
		onremove,
		/** Extra content per item, e.g. a membership expiry. */
		detail,
		...rest
	}: {
		title: string;
		count?: number;
		items: Array<string | AdminUser>;
		suggestions?: AdminUser[];
		allowEmailInvite?: boolean;
		allowLuId?: boolean;
		/** Shows the list without the add form or remove buttons. */
		readonly?: boolean;
		/** Hide only the add form while keeping the remove buttons. */
		showAdd?: boolean;
		addLabel?: string;
		addText?: string;
		removeText?: string;
		onadd: (value: string) => Promise<void>;
		onremove?: (value: string) => Promise<void>;
		detail?: Snippet<[{ user_id: string; name?: string; until?: string | null }]>;
	} & HTMLAttributes<EventTarget> = $props();
	let value = $state('');
	let query = $state('');
	let resetKey = $state(0);
	let busy = $state(false);
	const userOptions = $derived(
		suggestions.map((user) => ({
			id: user.user_id,
			label: `${user.name ?? user.user_id} · ${user.user_id}`,
			user
		}))
	);
	const comboOptions = $derived.by(() => {
		const search = query.trim();
		const base: UserOption[] = [];
		if (search) {
			const email = search.replace(/^email:/, '');
			const userId =
				allowEmailInvite && /^\S+@\S+\.\S+$/.test(email)
					? `email:${email}`
					: allowLuId && !search.includes('@')
						? search.includes(':')
							? search
							: `lund-university:${search}`
						: undefined;
			if (userId && !userOptions.some((option) => option.id === userId)) {
				base.push({
					id: userId,
					label: `${m.add_user_suggestion({ id: userId })} · ${userId}`,
					user: { user_id: userId },
					createUserId: userId
				});
			}
		}
		base.unshift(...userOptions);
		if (value && !base.some((option) => option.id === value)) {
			base.push({
				id: value,
				label: `${m.add_user_suggestion({ id: value })} · ${value}`,
				user: { user_id: value },
				createUserId: value
			});
		}
		return base;
	});
	const optionDetails = $derived(new Map(comboOptions.map((option) => [option.id, option])));
	const candidate = $derived(value.trim() || query.trim());

	function userId(item: string | AdminUser): string {
		return typeof item === 'string' ? item : item.user_id;
	}

	function userName(item: string | AdminUser): string | undefined {
		return typeof item === 'string' ? undefined : item.name;
	}

	async function add(): Promise<void> {
		const entry = candidate;
		if (!entry) return;
		busy = true;
		try {
			await onadd(entry);
			value = '';
			query = '';
			resetKey += 1;
		} finally {
			busy = false;
		}
	}

	function handleQuery(next: string): void {
		query = next;
		if (next.trim()) value = '';
	}
</script>

<div {...rest}>
	<h3 class="section-title">
		{title}
		{#if count !== undefined}<span class="pill">{count}</span>{/if}
	</h3>
	{#if showAdd && !readonly}<div class="toolbar">
			<label class="field" style="flex: 1" use:noAutofill>
				<span>{addLabel}</span>
				{#key resetKey}
					<SearchSelect
						label={addLabel}
						showLabel={false}
						placeholder={addLabel}
						{value}
						options={comboOptions}
						allowCustom
						onquery={handleQuery}
						onchange={(id) => (value = id)}>
						{#snippet children({ option })}
							{@const entry = optionDetails.get(option.id)}
							<div class="combo-user">
								<strong
									>{entry?.createUserId
										? m.add_user_suggestion({ id: entry.createUserId })
										: (entry?.user.name ?? option.id)}</strong
								><code>{option.id}</code>
							</div>
						{/snippet}
					</SearchSelect>
				{/key}
			</label><button
				class="button-link secondary"
				type="button"
				disabled={busy || !candidate}
				onclick={() => void add()}>{addText}</button>
		</div>{/if}
	{#if items.length === 0}<p class="muted">{m.empty()}</p>{:else}<ul class="list">
			{#each items as item (userId(item))}<li>
					<div class="list-main">
						{#if userName(item)}<strong>{userName(item)}</strong>{/if}
						<code>{userId(item)}</code>
						{#if detail}{@render detail(typeof item === 'string' ? { user_id: item } : item)}{/if}
					</div>
					{#if onremove && !readonly}<button
							class="button-link secondary danger-button"
							type="button"
							onclick={() => void onremove?.(userId(item))}>{removeText}</button
						>{/if}
				</li>{/each}
		</ul>{/if}
</div>
