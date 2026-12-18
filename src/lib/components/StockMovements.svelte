<script lang="ts">
	import { resolve } from '$app/paths';
	import type { BriefActivity, StockTransaction } from '$lib/api/types';
	import { dateTime, localize } from '$lib/i18n';
	import * as m from '$lib/paraglide/messages';
	import { Switch } from '@svar-ui/svelte-core';

	let {
		groupId,
		transactions,
		activities
	}: {
		groupId: string;
		transactions: StockTransaction[];
		activities: BriefActivity[];
	} = $props();

	/** Client-side "show more" paging. */
	const PAGE_SIZE = 6;
	let shown = $state(PAGE_SIZE);
	let showSales = $state(false);
	let query = $state('');

	const visibleTransactions = $derived.by(() => {
		const listed = showSales
			? transactions
			: transactions.filter(
					(transaction) =>
						transaction.records.length !== 1 || transaction.records[0]?.kind !== 'sales'
				);
		const needle = query.trim().toLowerCase();
		if (!needle) return listed;
		return listed.filter((transaction) =>
			[transaction.name, ...transaction.records.map((record) => record.product_name)]
				.map((text) => localize(text, '').toLowerCase())
				.some((text) => text.includes(needle))
		);
	});
	$effect(() => {
		void query;
		void showSales;
		shown = PAGE_SIZE;
	});
	const shownTransactions = $derived(visibleTransactions.slice(0, shown));

	/** An unnamed movement is listed under its activity's name, falling back to its id. */
	function movementName(transaction: StockTransaction): string {
		const own = localize(transaction.name, '');
		if (own) return own;
		const activity = activities.find((entry) => entry.id === transaction.activity_id);
		return localize(activity?.title ?? {}, '') || transaction.id;
	}
</script>

<section class="card card-pad stack">
	<div class="toolbar">
		<h2 class="section-title">{m.stock_transactions()}</h2>
		<label class="switch-field">
			<Switch value={showSales} onchange={({ value }) => (showSales = value)} />
			<span>{m.stock_show_sales()}</span>
		</label>
		<label class="field stock-search">
			<input
				type="search"
				placeholder={m.stock_search_movements()}
				aria-label={m.stock_search_movements()}
				bind:value={query} />
		</label>
	</div>
	<p class="muted">{m.stock_sold_auto_help()}</p>
	{#if visibleTransactions.length === 0}
		<p class="empty-state">{m.empty()}</p>
	{:else}
		<ul class="list">
			{#each shownTransactions as transaction (transaction.id)}
				<li>
					<div class="list-main">
						<strong>{movementName(transaction)}</strong>
						<span>{dateTime(transaction.time)}</span>
					</div>
					<a
						class="button-link secondary"
						href={resolve('/stock/[groupId]/movements/[movementId]', {
							groupId,
							movementId: transaction.id
						})}>{m.edit()}</a>
				</li>
			{/each}
		</ul>
		{#if visibleTransactions.length > shown}
			<button
				class="button-link secondary show-more"
				type="button"
				onclick={() => (shown += PAGE_SIZE)}>
				{m.stock_show_more({ count: visibleTransactions.length - shown })}
			</button>
		{/if}
	{/if}
</section>

<style>
	/* the card stretches to the row height but its contents keep their natural height */
	section {
		align-content: start;
	}
	.show-more {
		justify-self: center;
	}
	.stock-search {
		margin-left: auto;
	}
	.stock-search input {
		min-width: 12rem;
		/* same pill shape as the product search */
		border-radius: 999px;
		padding: 8px 16px;
	}
</style>
