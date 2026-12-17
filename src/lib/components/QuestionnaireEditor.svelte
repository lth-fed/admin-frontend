<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		deleteAddon,
		deleteProduct,
		getMe,
		getProduct,
		listAddons,
		listGroupTree,
		listSalesTargets,
		saveAddon,
		saveProduct
	} from '$lib/api/admin';
	import { frontendError } from '$lib/api/client';
	import type { AdminSalesTarget, AvailableAddon, Group, PutProduct } from '$lib/api/types';
	import { administrableGroups, resolveActiveGroup } from '$lib/active-group';
	import GroupTreePicker from '$lib/components/GroupTreePicker.svelte';
	import LocalizedField from '$lib/components/LocalizedField.svelte';
	import { localize } from '$lib/i18n';
	import * as m from '$lib/paraglide/messages';
	import { emptyProduct, linkedAddons, productBody } from '$lib/product';
	import { toasts } from '$lib/toasts.svelte';
	import { ArrowLeft, Plus, Trash2 } from '@lucide/svelte';
	import { Switch } from '@svar-ui/svelte-core';

	let { id, groupId = '' }: { id: string | null; groupId?: string } = $props();

	let loading = $state(true);
	let saving = $state(false);
	let error = $state<string | null>(null);
	let groups = $state<Group[]>([]);
	let previousAddons = $state<AvailableAddon[]>([]);
	let form = $state<PutProduct>(emptyProduct());
	let questions = $state<AvailableAddon[]>([]);

	function emptyQuestion(): AvailableAddon {
		return {
			id: crypto.randomUUID(),
			name: { sv: '', en: '' },
			multiple_alternatives: false,
			has_text_field: false,
			required: false,
			is_dietary_preferences: false,
			options: [
				{
					id: crypto.randomUUID(),
					idx: 0,
					name: { sv: '', en: '' },
					price: 0,
					bookkeeping_prices: [],
					bookkeeping_price_categories: []
				}
			]
		};
	}

	function selectTarget(group: string, targets: AdminSalesTarget[]): AdminSalesTarget | undefined {
		const groupEntry = groups.find((entry) => entry.id === group);
		return (
			targets.find((target) => target.group_id === group) ??
			targets.find((target) =>
				groupEntry
					? groupEntry.path.startsWith(`${target.group_path}.`) ||
						groupEntry.path === target.group_path
					: false
			) ??
			targets[0]
		);
	}

	function applyProductDefaults(base: PutProduct, group: string, targetId: string): PutProduct {
		const start = new Date();
		const stop = new Date(start.getTime() + 100 * 365 * 86_400_000);
		return {
			...base,
			kind: 'questionnaire',
			group_id: base.group_id || group,
			sales_target_id: base.sales_target_id || targetId,
			price: 0,
			bookkeeping_tag_ids: [],
			bookkeeping_prices: [],
			sales_stock: 2_147_483_647,
			stock_real: 1,
			stock_unit: 'st',
			stock_price: 0,
			max_uses: 1,
			sales_start: base.sales_start || start.toISOString(),
			sales_stop: base.sales_stop || stop.toISOString(),
			resale_start: base.resale_start || start.toISOString(),
			resale_stop: base.resale_stop || start.toISOString(),
			store_general_sales: false,
			store_online_self_serve: false,
			tickets_guaranteed: false,
			tickets_require_other: false,
			allowed_group_ids: base.allowed_group_ids.length > 0 ? base.allowed_group_ids : [group],
			transfer_group_ids: [],
			addons: []
		};
	}

	$effect(() => {
		void load(id, groupId);
	});

	async function load(productId: string | null, selectedGroup: string): Promise<void> {
		loading = true;
		error = null;
		try {
			const [me, tree, targets] = await Promise.all([getMe(), listGroupTree(), listSalesTargets()]);
			groups = tree;
			const group =
				selectedGroup ||
				resolveActiveGroup('questionnaires', tree, me.admin_group_ids) ||
				administrableGroups(tree, me.admin_group_ids)[0]?.id ||
				'';
			const target = selectTarget(group, targets);
			if (productId) {
				const product = await getProduct(productId);
				const addons = await listAddons({ productId });
				previousAddons = addons;
				form = applyProductDefaults(productBody(product, []), product.group_id, target?.id ?? '');
				questions = linkedAddons(product, addons);
			} else {
				form = applyProductDefaults(
					emptyProduct(target?.id ?? '', undefined, group),
					group,
					target?.id ?? ''
				);
				questions = [emptyQuestion()];
			}
		} catch (cause) {
			error = frontendError(cause);
		} finally {
			loading = false;
		}
	}

	function updateQuestion(questionId: string, change: Partial<AvailableAddon>): void {
		questions = questions.map((question) =>
			question.id === questionId ? { ...question, ...change } : question
		);
	}

	function addQuestion(): void {
		questions = [...questions, emptyQuestion()];
	}

	function removeQuestion(questionId: string): void {
		questions = questions.filter((question) => question.id !== questionId);
	}

	function addOption(questionId: string): void {
		questions = questions.map((question) =>
			question.id === questionId
				? {
						...question,
						options: [
							...question.options,
							{
								id: crypto.randomUUID(),
								idx: question.options.length,
								name: { sv: '', en: '' },
								price: 0,
								bookkeeping_prices: [],
								bookkeeping_price_categories: []
							}
						]
					}
				: question
		);
	}

	function removeOption(questionId: string, optionId: string): void {
		questions = questions.map((question) =>
			question.id === questionId
				? {
						...question,
						options: question.options
							.filter((option) => option.id !== optionId)
							.map((option, idx) => ({ ...option, idx }))
					}
				: question
		);
	}

	function updateOption(
		questionId: string,
		optionId: string,
		change: Partial<AvailableAddon['options'][number]>
	): void {
		questions = questions.map((question) =>
			question.id === questionId
				? {
						...question,
						options: question.options.map((option) =>
							option.id === optionId ? { ...option, ...change } : option
						)
					}
				: question
		);
	}

	function cleanQuestions(): AvailableAddon[] {
		return questions.map((question) => ({
			...question,
			is_dietary_preferences: false,
			options: question.options.map((option, idx) => ({
				...option,
				idx,
				price: 0,
				bookkeeping_prices: [],
				bookkeeping_price_categories: []
			}))
		}));
	}

	function validate(): string | null {
		if (!form.name.sv.trim() || !form.name.en.trim()) return m.required_fields();
		if (!form.group_id || !form.sales_target_id) return m.required_fields();
		if (questions.length === 0) return m.required_fields();
		for (const question of questions) {
			if (!question.name.sv.trim() || !question.name.en.trim()) return m.required_fields();
			for (const option of question.options) {
				if (!option.name.sv.trim() || !option.name.en.trim()) return m.required_fields();
			}
		}
		return null;
	}

	async function save(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		saving = true;
		error = null;
		try {
			const issue = validate();
			if (issue) {
				error = issue;
				toasts.show('error', issue);
				return;
			}
			const productId = id ?? crypto.randomUUID();
			const base = $state.snapshot(form);
			const cleaned = cleanQuestions();
			// The product's add-on set must exist before its question add-ons can be written.
			await saveProduct(productId, { ...base, addons: previousAddons }, { notify: false });
			for (const question of cleaned) await saveAddon({ productId }, question);
			await saveProduct(productId, { ...base, addons: cleaned }, { notify: false });
			const kept = new Set(cleaned.map((question) => question.id));
			for (const addon of previousAddons) {
				if (!kept.has(addon.id)) await deleteAddon(addon.id);
			}
			previousAddons = cleaned;
			form = base;
			toasts.show('success', m.questionnaire_saved());
			if (!id) {
				await goto(resolve('/questionnaires/[id]', { id: productId }), { replaceState: true });
			}
		} catch (cause) {
			error = frontendError(cause);
		} finally {
			saving = false;
		}
	}

	async function remove(): Promise<void> {
		if (!id || !confirm(m.questionnaire_delete_confirm())) return;
		saving = true;
		try {
			await deleteProduct(id);
			await goto(resolve('/questionnaires'));
		} catch (cause) {
			error = frontendError(cause);
		} finally {
			saving = false;
		}
	}
</script>

<header class="page-header edit-page-header">
	<div>
		<p class="eyebrow">{m.nav_questionnaires()}</p>
		<h1>{m.product()} · {localize(form.name, '').trim() || m.empty_product()}</h1>
	</div>
	<div class="toolbar">
		<a class="button-link secondary" href={resolve('/questionnaires')}
			><ArrowLeft size={18} /> {m.back()}</a>
	</div>
</header>

{#if loading}
	<div class="center-stage">
		<div class="loader"></div>
		<p>{m.loading()}</p>
	</div>
{:else}
	<form class="stack" novalidate onsubmit={save}>
		{#if error}<p class="error-banner" role="alert">{error}</p>{/if}
		<section class="card card-pad stack">
			<h2>{m.details()}</h2>
			<LocalizedField
				value={form.name}
				labelSv={m.name_sv()}
				labelEn={m.name_en()}
				required
				onchange={(name) => (form = { ...form, name })} />
			<LocalizedField
				value={form.description}
				labelSv={m.description_sv()}
				labelEn={m.description_en()}
				multiline
				onchange={(description) => (form = { ...form, description })} />
		</section>
		<section class="card card-pad stack">
			<h2>{m.visibility_access()}</h2>
			<GroupTreePicker
				{groups}
				selectedIds={form.allowed_group_ids}
				inheritDescendants
				onchange={(allowed_group_ids) => {
					form = { ...form, allowed_group_ids };
				}} />
		</section>
		<section class="card card-pad stack">
			<div class="section-heading">
				<h2 class="section-title">
					{m.questionnaire_questions()} <span class="pill">{questions.length}</span>
				</h2>
				<button class="button-link" type="button" onclick={addQuestion}>
					<Plus size={17} />
					{m.news_add_question()}
				</button>
			</div>
			{#each questions as question, questionIndex (question.id)}
				<div class="card card-pad stack">
					<div class="section-heading">
						<h3 class="section-title">{m.news_question()} {questionIndex + 1}</h3>
						<button
							class="button-link secondary danger-button"
							type="button"
							disabled={saving || questions.length <= 1}
							onclick={() => removeQuestion(question.id)}>
							<Trash2 size={16} />
							{m.remove()}
						</button>
					</div>
					<LocalizedField
						value={question.name}
						labelSv={m.name_sv()}
						labelEn={m.name_en()}
						required
						onchange={(name) => updateQuestion(question.id, { name })} />
					<div class="switch-group">
						<label class="switch-field">
							<Switch
								value={question.required}
								onchange={({ value }) => updateQuestion(question.id, { required: value })} />
							<span>{m.addon_required()}</span>
						</label>
						<label class="switch-field">
							<Switch
								value={question.multiple_alternatives}
								onchange={({ value }) =>
									updateQuestion(question.id, { multiple_alternatives: value })} />
							<span>{m.addon_multiple_options()}</span>
						</label>
						<label class="switch-field">
							<Switch
								value={question.has_text_field}
								onchange={({ value }) => updateQuestion(question.id, { has_text_field: value })} />
							<span>{m.addon_text_field()}</span>
						</label>
					</div>
					{#each question.options as option, optionIndex (option.id)}
						<div class="toolbar">
							<div style="flex: 1">
								<LocalizedField
									value={option.name}
									labelSv={m.option_name_sv()}
									labelEn={m.option_name_en()}
									required
									onchange={(name) => updateOption(question.id, option.id, { name })} />
							</div>
							<button
								class="icon-button danger-button"
								type="button"
								aria-label={m.remove()}
								disabled={saving || question.options.length <= 1}
								onclick={() => removeOption(question.id, option.id)}>
								<Trash2 size={16} />
							</button>
						</div>
						<small class="muted">{m.news_option()} {optionIndex + 1}</small>
					{/each}
					<div>
						<button
							class="button-link secondary"
							type="button"
							onclick={() => addOption(question.id)}>
							<Plus size={16} />
							{m.news_add_option()}
						</button>
					</div>
				</div>
			{/each}
		</section>
		<div class="editor-action-dock">
			<button class="button-link" type="submit" disabled={saving}>
				{saving ? m.saving() : m.save()}
			</button>
			{#if id}
				<button
					class="button-link secondary danger-button"
					type="button"
					disabled={saving}
					onclick={() => void remove()}>
					<Trash2 size={17} />
					{m.delete_product()}
				</button>
			{/if}
		</div>
	</form>
{/if}
