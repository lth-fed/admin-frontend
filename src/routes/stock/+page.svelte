<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		getMe,
		listGroupProducts,
		listActivities,
		listGroupTree,
		listStock,
		listStockTransactions,
		setStockTracking,
		startStockInventory
	} from '$lib/api/admin';
	import { frontendError } from '$lib/api/client';
	import type {
		AdminProduct,
		BriefActivity,
		Group,
		StockLine,
		StockTransaction
	} from '$lib/api/types';
	import {
		administrableGroups,
		inventoryGroupKey,
		rememberActiveGroup,
		resolveActiveGroup
	} from '$lib/active-group';
	import ActiveGroupPicker from '$lib/components/ActiveGroupPicker.svelte';
	import { dateTime, kronor, localize } from '$lib/i18n';
	import * as m from '$lib/paraglide/messages';
	import { getLocale } from '$lib/paraglide/runtime';
	import { toasts } from '$lib/toasts.svelte';
	import { Switch } from '@svar-ui/svelte-core';
	import { SvelteMap } from 'svelte/reactivity';
	import { onMount } from 'svelte';

	let groups = $state<Group[]>([]);
	let adminGroupIds = $state<string[]>([]);
	let groupId = $state('');
	let lines = $state<StockLine[]>([]);
	let products = $state<AdminProduct[]>([]);
	let transactions = $state<StockTransaction[]>([]);
	let activities = $state<BriefActivity[]>([]);
	let showSales = $state(false);
	let levelsQuery = $state('');
	let movementsQuery = $state('');
	/** Client-side "show more" paging for both lists. */
	const LEVELS_PAGE_SIZE = 9;
	const MOVEMENTS_PAGE_SIZE = 6;
	let levelsShown = $state(LEVELS_PAGE_SIZE);
	let movementsShown = $state(MOVEMENTS_PAGE_SIZE);
	let showDiscontinued = $state(false);
	let loading = $state(true);
	let loadingStock = $state(false);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let requestToken = 0;

	const administrable = $derived(administrableGroups(groups, adminGroupIds));
	const group = $derived(groups.find((entry) => entry.id === groupId) ?? null);
	const tracking = $derived(group?.stock_tracking === true);
	const normalProducts = $derived(
		new Map(
			products
				.filter((product) => product.kind === 'normal')
				.map((product) => [product.id, product])
		)
	);
	type StockSortKey = 'name' | 'stock';
	let sortKey = $state<StockSortKey>('name');
	let sortDescending = $state(false);
	function sortBy(key: StockSortKey): void {
		if (sortKey === key) sortDescending = !sortDescending;
		else {
			sortKey = key;
			sortDescending = false;
		}
	}
	const collator = $derived(new Intl.Collator(getLocale(), { numeric: true, sensitivity: 'base' }));
	const sortedLines = $derived(
		lines
			.filter((line) => {
				if (!normalProducts.has(line.product_id)) return false;
				if (!showDiscontinued && !isOnSale(normalProducts.get(line.product_id))) return false;
				const needle = levelsQuery.trim().toLowerCase();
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
		void levelsQuery;
		void showDiscontinued;
		levelsShown = LEVELS_PAGE_SIZE;
	});
	const shownLines = $derived(sortedLines.slice(0, levelsShown));
	const itemLines = $derived(lines.filter((line) => normalProducts.has(line.product_id)));
	/** `stock_price` is micro-kr per unit; `kronor` expects öre. */
	const MICRO_KR_PER_ORE = 10_000;
	const stockValue = $derived(
		itemLines.reduce(
			(sum, line) => sum + (line.stock_price * Math.max(line.stock_real, 0)) / MICRO_KR_PER_ORE,
			0
		)
	);
	const lowStock = $derived(
		itemLines.filter((line) => line.sales_stock !== undefined && line.sales_stock <= 5).length
	);
	/** Taken out, sold and put back per product, across every movement of the group. */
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
	const visibleTransactions = $derived.by(() => {
		const listed = showSales
			? transactions
			: transactions.filter(
					(transaction) =>
						transaction.records.length !== 1 || transaction.records[0]?.kind !== 'sold'
				);
		const needle = movementsQuery.trim().toLowerCase();
		if (!needle) return listed;
		return listed.filter((transaction) =>
			[transaction.name, ...transaction.records.map((record) => record.product_name)]
				.map((text) => localize(text, '').toLowerCase())
				.some((text) => text.includes(needle))
		);
	});
	$effect(() => {
		void movementsQuery;
		void showSales;
		movementsShown = MOVEMENTS_PAGE_SIZE;
	});
	const shownTransactions = $derived(visibleTransactions.slice(0, movementsShown));

	onMount(async () => {
		try {
			const [me, tree] = await Promise.all([getMe(), listGroupTree()]);
			adminGroupIds = me.admin_group_ids;
			groups = tree;
			groupId = resolveActiveGroup(inventoryGroupKey, tree, me.admin_group_ids);
			rememberActiveGroup(inventoryGroupKey, groupId);
			// Stock is only fetched when tracking is enabled; otherwise nothing else clears `loading`.
			if (!tree.some((entry) => entry.id === groupId && entry.stock_tracking === true))
				loading = false;
		} catch (cause) {
			error = frontendError(cause);
			loading = false;
		}
	});

	$effect(() => {
		const id = groupId;
		if (tracking) void loadStock(id);
	});

	/** An unnamed movement is listed under its activity's name, falling back to its id. */
	function movementName(movement: {
		id: string;
		name: Record<string, string>;
		activity_id?: string | null;
	}): string {
		const own = localize(movement.name, '');
		if (own) return own;
		const activity = activities.find((entry) => entry.id === movement.activity_id);
		return localize(activity?.title ?? {}, '') || movement.id;
	}

	async function loadStock(id: string): Promise<void> {
		const token = ++requestToken;
		loadingStock = true;
		error = null;
		try {
			const [stock, movements, groupProducts, activityList] = await Promise.all([
				listStock(id),
				listStockTransactions(id),
				listGroupProducts(id),
				listActivities()
			]);
			if (token !== requestToken) return;
			lines = stock;
			transactions = movements;
			products = groupProducts;
			activities = activityList;
		} catch (cause) {
			if (token === requestToken) error = frontendError(cause);
		} finally {
			if (token === requestToken) {
				loadingStock = false;
				loading = false;
			}
		}
	}

	function isOnSale(product: AdminProduct | undefined): boolean {
		if (!product) return false;
		const now = Date.now();
		return (
			new Date(product.sales_start).getTime() <= now && now < new Date(product.sales_stop).getTime()
		);
	}

	function selectGroup(id: string): void {
		requestToken++;
		loadingStock = false;
		groupId = id;
		lines = [];
		products = [];
		transactions = [];
		loading = false;
	}

	async function enable(): Promise<void> {
		if (!group) return;
		busy = true;
		error = null;
		try {
			await setStockTracking(group.id, true);
			groups = groups.map((entry) =>
				entry.id === group.id ? { ...entry, stock_tracking: true } : entry
			);
			toasts.show('success', m.backend_success());
		} catch (cause) {
			error = frontendError(cause);
		} finally {
			busy = false;
		}
	}

	/**
	 * Books every product down to zero in one `inventory` movement and opens a stocktake, so what is
	 * counted on the shelves becomes the new stock level.
	 */
	async function startInventory(): Promise<void> {
		if (!groupId || !confirm(m.stock_inventory_start_confirm())) return;
		busy = true;
		error = null;
		try {
			const resetId = await startStockInventory(groupId);
			if (resetId) toasts.show('success', m.stock_inventory_reset_done());
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- the route is resolved, the query is appended
			await goto(`${resolve('/stock/[groupId]/movements/new', { groupId })}?mode=stocktake`);
		} catch (cause) {
			error = frontendError(cause);
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>{m.stock()} · {m.app_name()}</title></svelte:head>

<header class="page-header with-group-picker">
	<div>
		<p class="eyebrow">{m.nav_stock()}</p>
		<h1>{group ? localize(group.name, group.path) : m.stock()}</h1>
	</div>
	<div class="toolbar">
		{#if tracking}
			<button
				class="button-link secondary"
				type="button"
				disabled={busy}
				title={m.stock_inventory_start_help()}
				onclick={() => void startInventory()}>{m.stock_inventory_start()}</button>
			<a
				class="button-link secondary"
				href="{resolve('/stock/[groupId]/movements/new', { groupId })}?mode=procurement">
				{m.new_stock_purchase()}
			</a>
			<a class="button-link" href={resolve('/stock/[groupId]/movements/new', { groupId })}>
				{m.new_stock_transaction()}
			</a>
		{/if}
		<ActiveGroupPicker
			pageKey={inventoryGroupKey}
			{groups}
			{adminGroupIds}
			value={groupId}
			onchange={selectGroup} />
	</div>
</header>

{#if loading}
	<div class="center-stage">
		<div class="loader"></div>
		<p>{m.loading()}</p>
	</div>
{:else if administrable.length === 0}
	<p class="empty-state">{m.stock_no_group()}</p>
{:else}
	<div class="stack">
		{#if error}<p class="error-banner" role="alert">{error}</p>{/if}

		{#if !tracking}
			<section class="card card-pad stack">
				<h2 class="section-title">{m.stock_enable_tracking()}</h2>
				<p class="muted">{m.stock_enable_description()}</p>
				<div>
					<button class="button-link" type="button" disabled={busy} onclick={() => void enable()}>
						{busy ? m.saving() : m.stock_enable_button()}
					</button>
				</div>
			</section>
		{:else if loadingStock && lines.length === 0}
			<div class="center-stage"><div class="loader"></div></div>
		{:else}
			<div class="stock-summary">
				<div class="card card-pad">
					<span class="muted">{m.stock_products()}</span>
					<strong>{itemLines.length}</strong>
				</div>
				<div class="card card-pad">
					<span class="muted">{m.stock_value()}</span>
					<strong>{kronor(stockValue)}</strong>
				</div>
				<div class="card card-pad">
					<span class="muted">{m.stock_low()}</span>
					<strong>{lowStock}</strong>
				</div>
			</div>

			<div class="stock-columns">
				<section class="card card-pad stack">
					<div class="toolbar">
						<h2 class="section-title">{m.stock_levels()}</h2>
						<label class="switch-field">
							<Switch
								value={showDiscontinued}
								onchange={({ value }) => (showDiscontinued = value)} />
							<span>{m.stock_show_discontinued()}</span>
						</label>
						<label class="field stock-search">
							<input
								type="search"
								placeholder={m.product_search()}
								aria-label={m.product_search()}
								bind:value={levelsQuery} />
						</label>
					</div>
					{#if sortedLines.length === 0}
						<p class="empty-state">{m.empty()}</p>
					{:else}
						<table class="data-table stock-levels-table">
							<thead>
								<tr>
									<th
										aria-sort={sortKey === 'name'
											? sortDescending
												? 'descending'
												: 'ascending'
											: 'none'}>
										<button
											class="sort-button"
											class:active={sortKey === 'name'}
											type="button"
											onclick={() => sortBy('name')}
											>{m.product()}{#if sortKey === 'name'}{sortDescending
													? ' ▾'
													: ' ▴'}{/if}</button>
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
											>{m.stock_real()}{#if sortKey === 'stock'}{sortDescending
													? ' ▾'
													: ' ▴'}{/if}</button>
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
										<td
											>{kronor(
												(line.stock_price * Math.max(line.stock_real, 0)) / MICRO_KR_PER_ORE
											)}</td>
									</tr>
								{/each}
							</tbody>
						</table>
						{#if sortedLines.length > levelsShown}
							<button
								class="button-link secondary show-more"
								type="button"
								onclick={() => (levelsShown += LEVELS_PAGE_SIZE)}>
								{m.stock_show_more({ count: sortedLines.length - levelsShown })}
							</button>
						{/if}
					{/if}
				</section>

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
								bind:value={movementsQuery} />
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
						{#if visibleTransactions.length > movementsShown}
							<button
								class="button-link secondary show-more"
								type="button"
								onclick={() => (movementsShown += MOVEMENTS_PAGE_SIZE)}>
								{m.stock_show_more({ count: visibleTransactions.length - movementsShown })}
							</button>
						{/if}
					{/if}
				</section>
			</div>
		{/if}
	</div>
{/if}

<style>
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
	.stock-columns {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 18px;
		/* both cards share the row height, but their contents keep their natural height */
		align-items: stretch;
	}
	.stock-columns > section {
		align-content: start;
	}
	@media (max-width: 900px) {
		.stock-columns {
			grid-template-columns: 1fr;
		}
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
	.stock-summary {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
		gap: 0.75rem;
	}
	/* Shorter summary cards, so the two panels below fit on one screen. */
	.stock-summary .card {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
		padding: 14px 18px;
	}
	.stock-summary strong {
		font-size: 1.3rem;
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
