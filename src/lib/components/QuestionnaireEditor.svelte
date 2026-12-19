<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		deleteAddon,
		deleteProduct,
		getActivity,
		getProduct,
		listAddons,
		saveAddon,
		saveProduct
	} from '$lib/api/admin';
	import { frontendError } from '$lib/api/client';
	import type { AvailableAddon, PutProduct } from '$lib/api/types';
	import LocalizedField from '$lib/components/LocalizedField.svelte';
	import { localize } from '$lib/i18n';
	import BackButton from '$lib/components/BackButton.svelte';
	import * as m from '$lib/paraglide/messages';
	import { emptyProduct, linkedAddons, productBody } from '$lib/product';
	import { toasts } from '$lib/toasts.svelte';
	import { Plus, Trash2 } from '@lucide/svelte';
	import { Switch } from '@svar-ui/svelte-core';

	let {
		id,
		groupId = '',
		activityId = ''
	}: {
		id: string | null;
		groupId?: string;
		activityId?: string;
	} = $props();
	/** Opened from an activity's Linking tab: return there instead of the questionnaire list. */
	const backUrl = $derived(
		activityId
			? resolve('/activities/[id]?tab=products', { id: activityId })
			: resolve('/questionnaires')
	);

	let loading = $state(true);
	let saving = $state(false);
	let error = $state<string | null>(null);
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

	function newQuestionnaire(
		activityId: string,
		groupId: string,
		salesTargetId: string,
		allowedGroupIds: string[]
	): PutProduct {
		const start = new Date();
		const stop = new Date(start.getTime() + 100 * 365 * 86_400_000);
		return {
			...emptyProduct(salesTargetId, undefined, groupId),
			kind: 'questionnaire',
			activity_ids: [activityId],
			group_id: groupId,
			sales_target_id: salesTargetId,
			sales_stock: 2_147_483_647,
			sales_start: start.toISOString(),
			sales_stop: stop.toISOString(),
			resale_start: start.toISOString(),
			resale_stop: start.toISOString(),
			allowed_group_ids: allowedGroupIds,
			addons: []
		};
	}

	function questionnaireUrl(productId: string): string {
		const parts = [];
		if (groupId) parts.push(`group=${encodeURIComponent(groupId)}`);
		if (activityId) parts.push(`activity=${encodeURIComponent(activityId)}`);
		const query = parts.length ? `?${parts.join('&')}` : '';
		return `${resolve('/questionnaires/[id]', { id: productId })}${query}`;
	}

	$effect(() => {
		void load(id, activityId);
	});

	async function load(productId: string | null, activity: string): Promise<void> {
		loading = true;
		error = null;
		try {
			if (productId) {
				const product = await getProduct(productId);
				const addons = await listAddons({ productId });
				previousAddons = addons;
				form = productBody(product, []);
				questions = linkedAddons(product, addons);
			} else {
				if (!activity) throw new Error(m.not_found());
				const activityData = await getActivity(activity);
				const baseTicket = await getProduct(activityData.base_ticket);
				// A questionnaire starts with the activity's visibility; editors only manage its questions.
				const allowed = baseTicket.allowed_group_ids.length
					? baseTicket.allowed_group_ids
					: [activityData.sales_target_group_id];
				form = newQuestionnaire(
					activity,
					activityData.sales_target_group_id,
					baseTicket.sales_target_id,
					allowed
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
			const destination = !id && activityId ? backUrl : questionnaireUrl(productId);
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- helper returns a resolved route with its query
			await goto(destination, { replaceState: true });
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
			await goto(backUrl, { replaceState: true });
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
		<h1>
			{m.product_kind_questionnaire()} · {localize(form.name, '').trim() || m.empty_questionnaire()}
		</h1>
	</div>
	<div class="toolbar">
		<BackButton href={backUrl} />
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
			<button class="button-link" type="submit" disabled={saving}>
				{saving ? m.saving() : m.save()}
			</button>
		</div>
	</form>
{/if}
