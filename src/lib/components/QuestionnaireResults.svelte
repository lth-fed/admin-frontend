<script lang="ts">
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { getProduct, listAddons, listPurchasedTickets } from '$lib/api/admin';
	import { frontendError } from '$lib/api/client';
	import type { AdminProduct, AvailableAddon, PurchasedTicket } from '$lib/api/types';
	import { localize, type Localized } from '$lib/i18n';
	import * as m from '$lib/paraglide/messages';
	import { linkedAddons } from '$lib/product';
	import { ArrowLeft } from '@lucide/svelte';

	let {
		id,
		activityId = '',
		groupId = ''
	}: { id: string; activityId?: string; groupId?: string } = $props();

	let loading = $state(true);
	let error = $state<string | null>(null);
	let product = $state<AdminProduct | null>(null);
	let questions = $state<AvailableAddon[]>([]);
	let purchases = $state<PurchasedTicket[]>([]);

	type QuestionStats = {
		id: string;
		name: Localized;
		responses: number;
		options: { id: string; name: Localized; responses: number }[];
		textResponses: string[];
	};

	const stats = $derived<QuestionStats[]>(
		questions.map((question) => {
			const answers = purchases.flatMap((purchase) =>
				purchase.addons.filter((addon) => addon.addon_id === question.id)
			);
			const optionCounts: Record<number, number> = {};
			for (const answer of answers) {
				for (const idx of new Set(answer.selected_options)) {
					optionCounts[idx] = (optionCounts[idx] ?? 0) + 1;
				}
			}
			const textResponses = answers.flatMap((answer) =>
				answer.selected_text
					.split('\n')
					.map((line) => line.trim())
					.filter(Boolean)
			);
			return {
				id: question.id,
				name: question.name,
				responses: answers.length,
				options: question.options.map((option) => ({
					id: option.id,
					name: option.name,
					responses: optionCounts[option.idx] ?? 0
				})),
				textResponses
			};
		})
	);
	const backUrl = $derived(
		activityId
			? resolve('/activities/[id]?tab=products', { id: activityId })
			: resolve('/questionnaires')
	);
	const editUrl = $derived.by(() => {
		const parts = ['edit=1'];
		if (groupId) parts.push(`group=${encodeURIComponent(groupId)}`);
		if (activityId) parts.push(`activity=${encodeURIComponent(activityId)}`);
		return `${resolve('/questionnaires/[id]', { id })}?${parts.join('&')}`;
	});

	onMount(() => {
		void load();
	});

	async function load(): Promise<void> {
		loading = true;
		error = null;
		try {
			const [productData, addons, answers] = await Promise.all([
				getProduct(id),
				listAddons({ productId: id }),
				listPurchasedTickets(id)
			]);
			product = productData;
			questions = linkedAddons(productData, addons);
			purchases = answers;
		} catch (cause) {
			error = frontendError(cause);
		} finally {
			loading = false;
		}
	}
</script>

<svelte:head><title>{m.nav_questionnaires()} · {m.app_name()}</title></svelte:head>

<header class="page-header edit-page-header">
	<div>
		<p class="eyebrow">{m.nav_questionnaires()}</p>
		<h1>
			{m.product_kind_questionnaire()} · {localize(product?.name, '').trim() ||
				m.empty_questionnaire()}
		</h1>
	</div>
	<div class="toolbar">
		<a class="button-link secondary" href={backUrl}><ArrowLeft size={18} /> {m.back()}</a>
	</div>
</header>

{#if loading}
	<div class="center-stage">
		<div class="loader"></div>
		<p>{m.loading()}</p>
	</div>
{:else if error}
	<p class="error-banner" role="alert">{error}</p>
{:else if product}
	<div class="stack">
		{#if localize(product.description, '').trim()}
			<section class="card card-pad stack">
				<h2>{m.details()}</h2>
				<p>{localize(product.description, '')}</p>
			</section>
		{/if}
		<section class="card card-pad stack">
			<div class="section-heading">
				<h2 class="section-title">{m.questionnaire_results()}</h2>
				<span class="pill">{m.news_answer_count({ count: purchases.length })}</span>
			</div>
			{#if purchases.length === 0}
				<p class="empty-state">{m.news_no_responses()}</p>
			{/if}
			{#each stats as question (question.id)}
				<div class="card card-pad stack">
					<div class="section-heading">
						<h3 class="section-title">{localize(question.name, '')}</h3>
						<span class="pill">{m.news_answer_count({ count: question.responses })}</span>
					</div>
					{#if question.options.length > 0}
						<ul class="list">
							{#each question.options as option (option.id)}
								<li>
									<div class="list-main">
										<span>{localize(option.name, '')}</span>
										<span class="muted">{m.news_responses({ count: option.responses })}</span>
									</div>
								</li>
							{/each}
						</ul>
					{/if}
					{#if question.textResponses.length > 0}
						<strong>{m.news_text_responses()}</strong>
						<ul class="list">
							{#each question.textResponses as answer, index (index)}
								<li><div class="list-main"><span>{answer}</span></div></li>
							{/each}
						</ul>
					{/if}
					{#if question.responses === 0}
						<p class="muted">{m.news_no_responses()}</p>
					{/if}
				</div>
			{/each}
		</section>
		<div class="editor-action-dock">
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the route is resolved, the query is appended -->
			<a class="button-link" href={editUrl}>{m.edit()}</a>
		</div>
	</div>
{/if}
