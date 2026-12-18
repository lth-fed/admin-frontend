<script lang="ts">
	import { resolve } from '$app/paths';
	import { getMe, listActivities, listGroupProducts, listGroupTree } from '$lib/api/admin';
	import { frontendError } from '$lib/api/client';
	import type { AdminProduct, BriefActivity, Group } from '$lib/api/types';
	import {
		administrableGroups,
		inventoryGroupKey,
		rememberActiveGroup,
		resolveActiveGroup
	} from '$lib/active-group';
	import ActiveGroupPicker from '$lib/components/ActiveGroupPicker.svelte';
	import ExportPdf from '$lib/components/ExportPdf.svelte';
	import ReleaseMissedPill from '$lib/components/ReleaseMissedPill.svelte';
	import SearchSelect from '$lib/components/SearchSelect.svelte';
	import { dateTime, kronor, localize, sortByLocalizedName } from '$lib/i18n';
	import * as m from '$lib/paraglide/messages';
	import { OPEN_END, releaseMissed } from '$lib/product';
	import { ChevronRight, Plus } from '@lucide/svelte';

	let groups = $state<Group[]>([]);
	let adminGroupIds = $state<string[]>([]);
	let groupId = $state('');
	let products = $state<AdminProduct[]>([]);
	let loading = $state(true);
	let loadingProducts = $state(false);
	let error = $state<string | null>(null);
	let query = $state('');
	let exportProductId = $state('');
	let exportActivityId = $state('');
	// Activities the group's products are sold on; the export can be narrowed to one of them.
	let activityTitles = $state<BriefActivity[]>([]);
	const activities = $derived(
		activityTitles.filter((activity) =>
			products.some((product) => product.activity_ids.includes(activity.id))
		)
	);
	let requestToken = 0;

	const group = $derived(groups.find((entry) => entry.id === groupId) ?? null);
	const administrable = $derived(administrableGroups(groups, adminGroupIds));
	const visibleProducts = $derived(
		sortByLocalizedName(
			products.filter((product) => product.kind === 'normal'),
			(product) => product.name
		)
	);

	function matchesQuery(product: AdminProduct): boolean {
		const needle = query.trim().toLowerCase();
		if (!needle) return true;
		return [product.name.sv, product.name.en, product.description.sv, product.description.en]
			.filter(Boolean)
			.some((text) => text.toLowerCase().includes(needle));
	}

	const searchResults = $derived(visibleProducts.filter(matchesQuery));
	const exportProductOptions = $derived([
		{ id: '', label: m.choose() },
		...visibleProducts.map((product) => ({ id: product.id, label: localize(product.name, '') }))
	]);
	const exportActivityOptions = $derived([
		{ id: '', label: m.export_scope_all_activities() },
		...activities.map((activity) => ({ id: activity.id, label: localize(activity.title, '') }))
	]);

	$effect(() => {
		void load();
	});

	$effect(() => {
		const id = groupId;
		void loadProducts(id);
	});

	async function load(): Promise<void> {
		try {
			const [me, tree] = await Promise.all([getMe(), listGroupTree()]);
			adminGroupIds = me.admin_group_ids;
			groups = tree;
			groupId = resolveActiveGroup(inventoryGroupKey, tree, me.admin_group_ids);
			rememberActiveGroup(inventoryGroupKey, groupId);
			if (!groupId) loading = false;
		} catch (cause) {
			error = frontendError(cause);
			loading = false;
		}
	}

	async function loadProducts(id: string): Promise<void> {
		const token = ++requestToken;
		if (!id) {
			products = [];
			loadingProducts = false;
			return;
		}
		loadingProducts = true;
		error = null;
		try {
			const [list, briefs] = await Promise.all([listGroupProducts(id), listActivities()]);
			if (token === requestToken) {
				products = list;
				activityTitles = briefs;
			}
		} catch (cause) {
			if (token === requestToken) error = frontendError(cause);
		} finally {
			if (token === requestToken) {
				loadingProducts = false;
				loading = false;
			}
		}
	}

	function selectGroup(id: string): void {
		groupId = id;
	}

	type SaleState = 'live' | 'upcoming' | 'ended';

	function saleState(product: AdminProduct): SaleState {
		const now = Date.now();
		if (new Date(product.sales_start).getTime() > now) return 'upcoming';
		if (new Date(product.sales_stop).getTime() <= now) return 'ended';
		return 'live';
	}

	function saleStateLabel(state: SaleState): string {
		if (state === 'upcoming') return m.product_status_upcoming();
		if (state === 'ended') return m.product_status_ended();
		return m.product_status_live();
	}
</script>

<svelte:head><title>{m.products()} · {m.app_name()}</title></svelte:head>

<header class="page-header with-group-picker">
	<div>
		<p class="eyebrow">{m.nav_products()}</p>
		<h1>{group ? localize(group.name, group.path) : m.products_title()}</h1>
		<p class="muted">{m.products_description()}</p>
	</div>
	<div class="toolbar">
		<a class="button-link" href="{resolve('/products/new')}?group={groupId}">
			<Plus size={17} />
			{m.new_product()}
		</a>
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
	<p class="empty-state">{m.active_group_none()}</p>
{:else}
	<div class="stack">
		{#if error}<p class="error-banner" role="alert">{error}</p>{/if}

		<section class="card card-pad stack">
			<h2 class="section-title">{m.product_export_title()}</h2>
			<div class="grid-2">
				<SearchSelect
					label={m.product_export_product()}
					value={exportProductId}
					options={exportProductOptions}
					onchange={(id) => (exportProductId = id)} />
				<SearchSelect
					label={m.export_scope_activity()}
					value={exportActivityId}
					options={exportActivityOptions}
					onchange={(id) => (exportActivityId = id)} />
			</div>
			{#if exportProductId}
				<ExportPdf
					kind="sales"
					{groupId}
					activityId={exportActivityId || null}
					productId={exportProductId}
					fileName={`sales-product-${exportProductId}.pdf`} />
			{/if}
		</section>

		<div class="toolbar between product-filters">
			<label class="product-search">
				<input
					type="search"
					placeholder={m.product_search()}
					aria-label={m.product_search()}
					bind:value={query} />
			</label>
		</div>

		{#if loadingProducts}
			<div class="center-stage"><div class="loader"></div></div>
		{:else if searchResults.length === 0}
			<p class="empty-state">
				{products.length === 0 ? m.products_empty() : m.product_no_matches()}
			</p>
		{:else}
			<div class="product-grid">
				{#each searchResults as product (product.id)}
					{@const state = saleState(product)}
					{@const description = localize(product.description, '').trim()}
					{@const unlimitedWindow = product.sales_stop >= OPEN_END}
					<a
						class="card card-pad product-card"
						href="{resolve('/products/[id]', { id: product.id })}?group={groupId}">
						{#if product.image_url}
							<img
								class="product-card-image"
								src={product.image_url}
								alt={localize(product.name, '')}
								loading="lazy" />
						{/if}
						<div class="product-card-head">
							<strong>{localize(product.name, m.empty_product())}</strong>
							<ChevronRight size={16} class="product-card-chevron" />
						</div>
						{#if description}
							<p class="product-card-description">{description}</p>
						{/if}
						<div class="product-card-meta">
							<span class="product-price">{kronor(product.price)}</span>
							{#if releaseMissed(product)}<ReleaseMissedPill {product} />{/if}
							{#if product.sales_stock !== undefined}
								<span class="muted">
									{m.stock_available()}: {product.sales_stock}
								</span>
							{/if}
							<span class="pill status-{state}">{saleStateLabel(state)}</span>
						</div>
						<div class="product-card-foot">
							<span class="muted">
								{product.activity_ids.length > 0
									? m.product_activity_count({ count: product.activity_ids.length })
									: m.store_product()}
							</span>
							{#if !unlimitedWindow}
								<span class="muted product-window">
									{dateTime(product.sales_start)} – {dateTime(product.sales_stop)}
								</span>
							{/if}
						</div>
					</a>
				{/each}
			</div>
		{/if}
	</div>
{/if}

<style>
	.product-filters {
		gap: 12px;
	}
	.filter-chips {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.filter-chip {
		border: 1px solid #303531;
		border-radius: 999px;
		padding: 6px 14px;
		background: #161918;
		color: #b8bfba;
		font-size: 0.82rem;
		font-weight: 650;
		cursor: pointer;
	}
	.filter-chip:hover {
		border-color: #3d4a41;
	}
	.filter-chip.active {
		border-color: var(--accent, #7fb98a);
		background: #1d2420;
		color: #e6ece8;
	}
	.product-search input {
		min-width: 16rem;
		border: 1px solid #303531;
		border-radius: 999px;
		padding: 8px 16px;
		background: #161918;
		color: #e6ece8;
	}
	.product-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(270px, 1fr));
		align-items: start;
		gap: 16px;
	}
	/* CSS masonry: supported by browsers that ship grid lanes; others keep the row grid. */
	@supports (grid-template-rows: masonry) {
		.product-grid {
			grid-template-rows: masonry;
		}
	}
	@supports (display: grid-lanes) {
		.product-grid {
			display: grid-lanes;
		}
	}
	.product-card {
		display: flex;
		flex-direction: column;
		gap: 10px;
		text-decoration: none;
		color: inherit;
		transition:
			border-color 120ms ease,
			transform 120ms ease;
	}
	.product-card:hover {
		border-color: #3d4a41;
		transform: translateY(-1px);
	}
	.product-card-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 10px;
	}
	.product-card-head strong {
		line-height: 1.3;
	}
	.product-card-chevron {
		flex: none;
		margin-top: 2px;
		color: #6b716d;
		transition: color 120ms ease;
	}
	.product-card:hover .product-card-chevron {
		color: var(--accent, #7fb98a);
	}
	.product-card-image {
		width: 100%;
		aspect-ratio: 16 / 9;
		object-fit: cover;
		border-radius: 0.5rem;
	}
	.product-card-description {
		margin: 0;
		color: #969d98;
		font-size: 0.86rem;
		line-height: 1.45;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.product-card-meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
	}
	.product-price {
		font-weight: 700;
	}
	.product-card-foot {
		display: flex;
		flex-direction: column;
		gap: 2px;
		font-size: 0.78rem;
		padding-top: 8px;
		border-top: 1px solid #2a2f2c;
	}
	.product-window {
		line-height: 1.35;
	}
	.status-live {
		border: 1px solid #3f6b4b;
		color: #a7d9b3;
	}
	.status-upcoming {
		border: 1px solid #6b613f;
		color: #e0d09a;
	}
	.status-ended {
		border: 1px solid #343a36;
		opacity: 0.65;
	}
	@media (max-width: 700px) {
		.product-search input {
			min-width: 0;
			width: 100%;
		}
	}
</style>
