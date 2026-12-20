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
	import {
		loadSalesCategories,
		saveSalesCategories,
		type SalesCategory
	} from '$lib/sales-categories';
	import { isOnSale } from '$lib/stock-products';
	import { Plus, Trash2 } from '@lucide/svelte';
	import { Switch } from '@svar-ui/svelte-core';
	import { onMount } from 'svelte';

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
	// PROOF OF CONCEPT: sales categories are a frontend-only mock (localStorage), see sales-categories.ts.
	let showCategories = $state(false);
	let categories = $state<SalesCategory[]>([]);
	let openCategoryId = $state<string | null>(null);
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

	onMount(() => {
		void load();
	});

	$effect(() => {
		const id = groupId;
		// A new group starts without data or an export selection from the previous one.
		products = [];
		exportProductId = '';
		exportActivityId = '';
		// PROOF OF CONCEPT: mock categories are kept per group in localStorage.
		categories = loadSalesCategories(id);
		openCategoryId = null;
		void loadProducts(id);
	});

	// PROOF OF CONCEPT: helpers for the mock categories; remove with sales-categories.ts.
	const assignedProductIds = $derived(
		new Set(categories.flatMap((category) => category.productIds))
	);
	const unassignedProducts = $derived(
		visibleProducts.filter((product) => !assignedProductIds.has(product.id))
	);
	const unassignedProductOptions = $derived(
		unassignedProducts.map((product) => ({ id: product.id, label: localize(product.name, '') }))
	);

	function persistCategories(): void {
		saveSalesCategories(groupId, categories);
	}

	function addCategory(): void {
		const category: SalesCategory = {
			id: crypto.randomUUID(),
			name: m.product_new_category(),
			productIds: []
		};
		categories = [...categories, category];
		openCategoryId = category.id;
		persistCategories();
	}

	function renameCategory(id: string, name: string): void {
		categories = categories.map((category) =>
			category.id === id ? { ...category, name } : category
		);
		persistCategories();
	}

	function toggleCategory(id: string): void {
		openCategoryId = openCategoryId === id ? null : id;
	}

	/** A product belongs to at most one category, so it is removed from the others first. */
	function addProductToCategory(categoryId: string, productId: string): void {
		categories = categories.map((category) => {
			const productIds = category.productIds.filter((id) => id !== productId);
			if (category.id === categoryId) productIds.push(productId);
			return { ...category, productIds };
		});
		persistCategories();
	}

	function removeProductFromCategory(categoryId: string, productId: string): void {
		categories = categories.map((category) =>
			category.id === categoryId
				? { ...category, productIds: category.productIds.filter((id) => id !== productId) }
				: category
		);
		persistCategories();
	}

	function productsInCategory(category: SalesCategory): AdminProduct[] {
		return visibleProducts.filter((product) => category.productIds.includes(product.id));
	}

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
		if (new Date(product.sales_start).getTime() > Date.now()) return 'upcoming';
		return isOnSale(product) ? 'live' : 'ended';
	}

	function saleStateLabel(state: SaleState): string {
		if (state === 'upcoming') return m.product_status_upcoming();
		if (state === 'ended') return m.product_status_ended();
		return m.product_status_live();
	}
</script>

<svelte:head><title>{m.products()} · {m.app_name()}</title></svelte:head>

<svelte:window
	onclick={(event) => {
		if (!openCategoryId) return;
		// composedPath() keeps the nodes from dispatch time, so a button that disappears from the
		// list (after adding/removing a product) still counts as a click inside the category box.
		const insideCategory = event.composedPath().some(
			(node) =>
				node instanceof Element &&
				// The product picker is a SearchSelect whose dropdown is portalled to <body>.
				(node.classList.contains('category-box') ||
					node.classList.contains('options') ||
					node.getAttribute('role') === 'option')
		);
		if (!insideCategory) openCategoryId = null;
	}} />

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

		{#if products.length > 0}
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
		{/if}

		<div class="toolbar between product-filters">
			<label class="product-search">
				<input
					type="search"
					placeholder={m.product_search()}
					aria-label={m.product_search()}
					bind:value={query} />
			</label>
			<label class="switch-field">
				<Switch value={showCategories} onchange={({ value }) => (showCategories = value)} />
				<span>{m.product_show_categories()}</span>
			</label>
		</div>

		<!-- PROOF OF CONCEPT: mock sales categories (client-side only, see sales-categories.ts). -->
		{#if showCategories}
			<section class="card card-pad stack sales-categories">
				<div class="toolbar between">
					<h2 class="section-title">{m.sales_categories()}</h2>
					<button class="button-link secondary" type="button" onclick={addCategory}>
						<Plus size={16} />
						{m.product_add_category()}
					</button>
				</div>
				{#if categories.length === 0}
					<p class="empty-state">{m.product_categories_empty()}</p>
				{:else}
					<div class="category-boxes">
						{#each categories as category (category.id)}
							{@const members = productsInCategory(category)}
							<div class="category-box" class:open={openCategoryId === category.id}>
								<button
									class="category-toggle"
									type="button"
									aria-expanded={openCategoryId === category.id}
									aria-label={m.sales_categories()}
									onclick={() => toggleCategory(category.id)}></button>
								<div class="category-head">
									<input
										class="category-name"
										aria-label={m.product_category_name()}
										placeholder={m.product_new_category()}
										value={category.name}
										oninput={(event) => renameCategory(category.id, event.currentTarget.value)} />
									<span class="category-count">{category.productIds.length}</span>
								</div>
								<div class="category-popover">
									{#if members.length === 0}
										<p class="muted">{m.product_category_empty()}</p>
									{:else}
										<ul class="list category-members">
											{#each members as product (product.id)}
												<li>
													<span>{localize(product.name, '')}</span>
													{#if openCategoryId === category.id}
														<button
															type="button"
															class="icon-button danger-button"
															aria-label={m.remove()}
															onclick={() => removeProductFromCategory(category.id, product.id)}>
															<Trash2 size={14} />
														</button>
													{/if}
												</li>
											{/each}
										</ul>
									{/if}
									{#if openCategoryId === category.id}
										<div class="category-add">
											<span class="category-add-title">{m.product_category_unassigned()}</span>
											{#if unassignedProducts.length === 0}
												<p class="muted">{m.product_category_all_assigned()}</p>
											{:else}
												<SearchSelect
													label={m.product_category_add()}
													showLabel={false}
													placeholder={m.product_search()}
													value=""
													options={unassignedProductOptions}
													emptyLabel={m.product_no_matches()}
													focusOnMount
													onchange={(productId) => addProductToCategory(category.id, productId)} />
											{/if}
										</div>
									{/if}
								</div>
							</div>
						{/each}
					</div>
				{/if}
			</section>
		{/if}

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
						</div>
						{#if description}
							<p class="product-card-description">{description}</p>
						{/if}
						<div class="product-card-meta">
							<span class="product-price">{kronor(product.price)}</span>
							{#if releaseMissed(product)}<ReleaseMissedPill {product} />{/if}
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
	/* PROOF OF CONCEPT: mock sales categories. */
	/* Same grid as the product cards, so a category box is as large as a product card. */
	.category-boxes {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(270px, 1fr));
		grid-auto-rows: 1fr;
		gap: 16px;
	}
	.category-box {
		position: relative;
	}
	/* The box background is a button behind the content, so anywhere but the name opens the popover. */
	.category-toggle {
		position: absolute;
		inset: 0;
		border: 1px solid #303531;
		border-radius: 18px;
		padding: 0;
		background: #161918;
		cursor: pointer;
	}
	.category-box:hover .category-toggle,
	.category-box.open .category-toggle {
		border-color: #3d4a41;
	}
	.category-head {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 4px;
		min-height: 8.5rem;
		padding: 18px 20px;
		pointer-events: none;
	}
	.category-name {
		align-self: stretch;
		min-width: 0;
		pointer-events: auto;
		border: 1px solid transparent;
		border-radius: 8px;
		padding: 2px 6px;
		margin: -2px -6px;
		color: #e4e7e5;
		background: transparent;
		font: inherit;
		font-size: 1.05rem;
		font-weight: 650;
	}
	.category-box:hover .category-name,
	.category-name:focus {
		border-color: #3d4a41;
		background: #141715;
	}
	.category-count {
		pointer-events: none;
		padding-top: 2px;
		color: #969d98;
		font-size: 0.78rem;
	}
	.category-popover {
		position: absolute;
		top: calc(100% + 6px);
		right: 0;
		left: 0;
		z-index: 20;
		display: none;
		gap: 8px;
		min-width: 18rem;
		max-width: 80vw;
		/* No overflow here: the SearchSelect dropdown renders inside the popover. */
		border: 1px solid #303531;
		border-radius: 10px;
		padding: 10px;
		background: #1a1d1b;
		box-shadow: 0 12px 30px rgb(0 0 0 / 0.35);
		pointer-events: none;
	}
	.category-box:hover .category-popover,
	.category-box.open .category-popover {
		display: grid;
	}
	.category-box.open .category-popover {
		pointer-events: auto;
	}
	.category-members {
		max-height: 10rem;
		overflow-y: auto;
	}
	.category-popover .list {
		gap: 4px;
	}
	.category-popover .list > li {
		padding: 2px 0;
		font-size: 0.85rem;
	}
	.category-add {
		display: grid;
		gap: 6px;
		border-top: 1px solid #303531;
		padding-top: 8px;
	}
	.category-add-title {
		color: #969d98;
		font-size: 0.78rem;
		font-weight: 650;
		letter-spacing: 0.04em;
		text-transform: uppercase;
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
		flex-direction: column;
		align-items: flex-start;
		gap: 6px;
	}
	.product-price {
		font-weight: 700;
	}
	.product-card-foot {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 6px;
		font-size: 0.78rem;
		padding-top: 8px;
		border-top: 1px solid #2a2f2c;
	}
	.product-window {
		line-height: 1.35;
		white-space: normal;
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
