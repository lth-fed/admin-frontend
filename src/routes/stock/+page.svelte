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
	import StockLevels from '$lib/components/StockLevels.svelte';
	import StockMovements from '$lib/components/StockMovements.svelte';
	import { kronor, localize } from '$lib/i18n';
	import { isOnSale, normalProductMap } from '$lib/stock-products';
	import * as m from '$lib/paraglide/messages';
	import { toasts } from '$lib/toasts.svelte';
	import { onMount } from 'svelte';

	let groups = $state<Group[]>([]);
	let adminGroupIds = $state<string[]>([]);
	let groupId = $state('');
	let lines = $state<StockLine[]>([]);
	let products = $state<AdminProduct[]>([]);
	let transactions = $state<StockTransaction[]>([]);
	let activities = $state<BriefActivity[]>([]);
	let loading = $state(true);
	let loadingStock = $state(false);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let requestToken = 0;

	const administrable = $derived(administrableGroups(groups, adminGroupIds));
	const group = $derived(groups.find((entry) => entry.id === groupId) ?? null);
	const tracking = $derived(group?.stock_tracking === true);
	const normalProducts = $derived(normalProductMap(products));
	// The summary covers what is on sale now; showing discontinued rows in the table does not change it.
	const itemLines = $derived(
		lines.filter((line) => {
			const product = normalProducts.get(line.product_id);
			return product !== undefined && isOnSale(product);
		})
	);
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
		// A new group starts from nothing: invalidate in-flight requests and clear the old data.
		requestToken++;
		lines = [];
		products = [];
		transactions = [];
		activities = [];
		loadingStock = false;
		if (tracking) void loadStock(id);
	});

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

	function selectGroup(id: string): void {
		loading = false;
		groupId = id;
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
				<StockLevels {lines} {products} {transactions} />
				<StockMovements {groupId} {transactions} {activities} />
			</div>
		{/if}
	</div>
{/if}

<style>
	.stock-columns {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 18px;
		/* both cards share the row height, but their contents keep their natural height */
		align-items: stretch;
	}
	@media (max-width: 900px) {
		.stock-columns {
			grid-template-columns: 1fr;
		}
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
</style>
