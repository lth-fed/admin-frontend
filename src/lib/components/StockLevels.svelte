<script lang="ts">
	import { resolve } from '$app/paths';
	import type { AdminProduct, StockLine, StockTransaction } from '$lib/api/types';
	import { kronor, localize } from '$lib/i18n';
	import * as m from '$lib/paraglide/messages';
	import { getLocale } from '$lib/paraglide/runtime';
	import { isOnSale, normalProductMap } from '$lib/stock-products';
	import { SvelteMap } from 'svelte/reactivity';
	import { Switch } from '@svar-ui/svelte-core';

	let {
		lines,
		products,
		transactions
	}: {
		lines: StockLine[];
		products: AdminProduct[];
		transactions: StockTransaction[];
	} = $props();

	/** Client-side "show more" paging. */
	const PAGE_SIZE = 9;
	let shown = $state(PAGE_SIZE);
	let showDiscontinued = $state(false);
	let query = $state('');
	type SortKey = 'name' | 'stock';
	let sortKey = $state<SortKey>('name');
	let sortDescending = $state(false);

	function sortBy(key: SortKey): void {
		if (sortKey === key) sortDescending = !sortDescending;
		else {
			sortKey = key;
			sortDescending = false;
		}
	}

	const normalProducts = $derived(normalProductMap(products));
	const collator = $derived(new Intl.Collator(getLocale(), { numeric: true, sensitivity: 'base' }));
	const sortedLines = $derived(
		lines
			.filter((line) => {
				if (!normalProducts.has(line.product_id)) return false;
				if (!showDiscontinued && !isOnSale(normalProducts.get(line.product_id))) return false;
				const needle = query.trim().toLowerCase();
				return !needle || localize(line.name, '').toLowerCase().includes(needle);
			})
			.sort((left, right) => {
				const byName = collator.compare(localize(left.name, ''), localize(right.name, ''));
				if (sortKey === 'name') return sortDescending ? -byName : byName;
				const byStock = left.stock_real - right.stock_real;
				if (byStock !== 0) return sortDescending ? -byStock : byStock;
				// Equal stock falls back to the product name so the order stays stable.
				return byName;
			})
	);
	// A new filter starts again from the first page.
	$effect(() => {
		void query;
		void showDiscontinued;
		shown = PAGE_SIZE;
	});
	const shownLines = $derived(sortedLines.slice(0, shown));
	/** `stock_price` is micro-kr per unit; `kronor` expects öre. */
	const MICRO_KR_PER_ORE = 10_000;
	const movementTotals = $derived.by(() => {
		const totals = new SvelteMap<string, { takeOut: number; sold: number; putBack: number }>();
		for (const transaction of transactions) {
			for (const record of transaction.records) {
				const entry = totals.get(record.product_id) ?? { takeOut: 0, sold: 0, putBack: 0 };
				if (record.kind === 'take-out') entry.takeOut += record.amount;
				if (record.kind === 'put-back') entry.putBack += record.amount;
				if (record.kind === 'sold') entry.sold += record.amount;
				if (record.kind === 'sold-refund') entry.sold -= record.amount;
				totals.set(record.product_id, entry);
			}
		}
		return totals;
	});
</script>

<section class="card card-pad stack">
	<div class="toolbar">
		<h2 class="section-title">{m.stock_levels()}</h2>
		<label class="switch-field">
			<Switch value={showDiscontinued} onchange={({ value }) => (showDiscontinued = value)} />
			<span>{m.stock_show_discontinued()}</span>
		</label>
		<label class="field stock-search">
			<input
				type="search"
				placeholder={m.product_search()}
				aria-label={m.product_search()}
				bind:value={query} />
		</label>
	</div>
	{#if sortedLines.length === 0}
		<p class="empty-state">{m.empty()}</p>
	{:else}
		<table class="data-table stock-levels-table">
			<thead>
				<tr>
					<th
						aria-sort={sortKey === 'name' ? (sortDescending ? 'descending' : 'ascending') : 'none'}>
						<button
							class="sort-button"
							class:active={sortKey === 'name'}
							type="button"
							onclick={() => sortBy('name')}
							>{m.product()}{#if sortKey === 'name'}{sortDescending ? ' ▾' : ' ▴'}{/if}</button>
					</th>
					<th
						aria-sort={sortKey === 'stock'
							? sortDescending
								? 'descending'
								: 'ascending'
							: 'none'}>
						<button
							class="sort-button"
							class:active={sortKey === 'stock'}
							type="button"
							onclick={() => sortBy('stock')}
							>{m.stock_real()}{#if sortKey === 'stock'}{sortDescending ? ' ▾' : ' ▴'}{/if}</button>
					</th>
					<th>{m.stock_value()}</th>
				</tr>
			</thead>
			<tbody>
				{#each shownLines as line (line.product_id)}
					{@const totals = movementTotals.get(line.product_id)}
					<tr>
						<td>
							<a href={resolve('/products/[id]', { id: line.product_id })}
								>{localize(line.name, '')}</a>
							{#if totals}
								<span class="movement-totals">
									{m.stock_take_out()}
									{totals.takeOut} · {m.stock_sales()}
									{totals.sold} · {m.stock_put_back()}
									{totals.putBack}
								</span>
							{/if}
						</td>
						<td>{line.stock_real} {line.stock_unit}</td>
						<td>{kronor((line.stock_price * Math.max(line.stock_real, 0)) / MICRO_KR_PER_ORE)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
		{#if sortedLines.length > shown}
			<button
				class="button-link secondary show-more"
				type="button"
				onclick={() => (shown += PAGE_SIZE)}>
				{m.stock_show_more({ count: sortedLines.length - shown })}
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
	.sort-button {
		padding: 0;
		border: 0;
		color: #969d98;
		background: transparent;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.sort-button.active {
		color: #e4e7e5;
	}
	/* Fixed column widths so the columns don't shift with the content. */
	.stock-levels-table {
		table-layout: fixed;
	}
	.stock-levels-table th:nth-child(2),
	.stock-levels-table td:nth-child(2),
	.stock-levels-table th:nth-child(3),
	.stock-levels-table td:nth-child(3) {
		width: 8rem;
		text-align: right;
	}
	.stock-levels-table th:first-child,
	.stock-levels-table td:first-child {
		overflow-wrap: anywhere;
	}
	.data-table {
		width: 100%;
		border-collapse: collapse;
	}
	.data-table th,
	.data-table td {
		text-align: left;
		padding: 0.4rem 0.6rem;
		border-bottom: 1px solid var(--border, #ddd);
	}
	.movement-totals {
		display: block;
		color: #969d98;
		font-size: 0.75rem;
	}
</style>
