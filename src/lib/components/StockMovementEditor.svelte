<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		createStockTransaction,
		deleteStockTransaction,
		listActivities,
		listGroupProducts,
		listGroupTree,
		listProductTags,
		listStock,
		listStockTransactions,
		replenishStockSalesStock,
		updateStockTransaction
	} from '$lib/api/admin';
	import { frontendError } from '$lib/api/client';
	import type {
		AdminProduct,
		AdminProductTag,
		BriefActivity,
		Group,
		PutStockTransaction,
		StockLine,
		StockRecordKind
	} from '$lib/api/types';
	import ExportPdf from '$lib/components/ExportPdf.svelte';
	import LocalizedField from '$lib/components/LocalizedField.svelte';
	import SearchSelect from '$lib/components/SearchSelect.svelte';
	import { localize, sortByLocalizedName } from '$lib/i18n';
	import * as m from '$lib/paraglide/messages';
	import { getLocale } from '$lib/paraglide/runtime';
	import { toasts } from '$lib/toasts.svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import { ChevronDown, ChevronRight } from '@lucide/svelte';
	import { onMount } from 'svelte';

	let {
		groupId,
		movementId = null,
		/** Activity a new movement is opened from; preselected and linked on save. */
		presetActivityId = null,
		/**
		 * A movement either handles the store/activities, buys from suppliers, or is a stocktake
		 * (counted levels as signed `inventory` adjustments).
		 */
		mode = 'store'
	}: {
		groupId: string;
		movementId?: string | null;
		presetActivityId?: string | null;
		mode?: MovementMode;
	} = $props();

	type MovementMode = 'store' | 'procurement' | 'stocktake';

	const KIND_LABELS: Record<StockRecordKind, () => string> = {
		purchase: m.stock_purchase,
		refund: m.stock_refund,
		'take-out': m.stock_take_out,
		'put-back': m.stock_put_back,
		sales: m.stock_sales,
		'sales-refund': m.stock_sales_refund,
		balance: m.stock_balance,
		inventory: m.stock_inventory
	};
	const STORE_KINDS: StockRecordKind[] = [
		'take-out',
		'put-back',
		'sales',
		'sales-refund',
		'balance'
	];
	const PROCUREMENT_KINDS: StockRecordKind[] = ['purchase', 'refund'];
	/** A stocktake only records counted levels; the reset movement already zeroed the books. */
	const STOCKTAKE_KINDS: StockRecordKind[] = ['inventory'];
	// Only the initial mode matters; a stored movement decides for itself once loaded.
	// svelte-ignore state_referenced_locally
	let effectiveMode = $state<MovementMode>(mode);
	const procurement = $derived(effectiveMode === 'procurement');
	const stocktake = $derived(effectiveMode === 'stocktake');
	const modeKinds = $derived(
		procurement ? PROCUREMENT_KINDS : stocktake ? STOCKTAKE_KINDS : STORE_KINDS
	);
	/** Sales and their refunds come from checkouts, so they are never recorded by hand here. */
	const CHECKOUT_KINDS: StockRecordKind[] = ['sales', 'sales-refund'];
	/** One entry point per kind: the button creates that kind's group of rows. */
	const addActions = $derived(
		modeKinds
			.filter((kind) => !CHECKOUT_KINDS.includes(kind))
			.map((kind) => ({ kind, label: KIND_LABELS[kind]() }))
	);

	let group = $state<Group | null>(null);
	let lines = $state<StockLine[]>([]);
	/** Bookkeeping/product tag per product, from its first tag, shown per row. */
	const productTagLabels = new SvelteMap<string, string>();
	/** Product description, shown truncated between the product and its tag. */
	const productDescriptions = new SvelteMap<string, string>();
	type SortKey = 'name' | 'tag';
	/** No sorting until a column header is pressed; pressing it again restores insertion order. */
	let sortKey = $state<SortKey | null>(null);
	let name = $state<Record<string, string>>({ sv: '', en: '' });
	let existingId = $state<string | null>(null);
	// Only the first value matters: the movement is opened from one activity and then edited.
	// svelte-ignore state_referenced_locally
	let activityId = $state(presetActivityId ?? '');
	let activities = $state<BriefActivity[]>([]);
	/** `amount` is null while the field is still empty (a fresh row). */
	type MovementRecord = { product_id: string; amount: number | null; kind: StockRecordKind };
	let records = $state<MovementRecord[]>([]);
	let loading = $state(true);
	let saving = $state(false);
	let error = $state<string | null>(null);

	const sortedLines = $derived(sortByLocalizedName(lines, (line) => line.name));
	const productOptions = $derived(
		sortedLines.map((line) => ({ id: line.product_id, label: localize(line.name, '') }))
	);

	type Balance = {
		takeOut: number;
		sold: number;
		putBack: number;
		balance: number;
		salesRefund: number;
		supplierReturn: number;
		purchased: number;
	};
	const emptyBalance = (): Balance => ({
		takeOut: 0,
		sold: 0,
		putBack: 0,
		balance: 0,
		salesRefund: 0,
		supplierReturn: 0,
		purchased: 0
	});

	/**
	 * Per product, in the bookkeeping identity:
	 * take-out − sold − put-back − balance + sale refunds + supplier returns − purchased.
	 * Zero means every unit is accounted for.
	 */
	const reconciliation = $derived.by(() => {
		const byProduct = new SvelteMap<string, Balance>();
		for (const record of records) {
			const entry = byProduct.get(record.product_id) ?? emptyBalance();
			const amount = record.amount ?? 0;
			if (record.kind === 'take-out') entry.takeOut += amount;
			if (record.kind === 'sales') entry.sold += amount;
			if (record.kind === 'put-back') entry.putBack += amount;
			if (record.kind === 'balance') entry.balance += amount;
			if (record.kind === 'sales-refund') entry.salesRefund += amount;
			if (record.kind === 'refund') entry.supplierReturn += amount;
			if (record.kind === 'purchase') entry.purchased += amount;
			byProduct.set(record.product_id, entry);
		}
		return [...byProduct.entries()].map(([productId, entry]) => ({
			productId,
			name: productOptions.find((option) => option.id === productId)?.label || productId,
			...entry,
			total:
				entry.takeOut -
				entry.sold -
				entry.putBack -
				entry.balance +
				entry.salesRefund +
				entry.supplierReturn -
				entry.purchased
		}));
	});

	onMount(async () => {
		try {
			const [tree, stock, activityList, groupProducts, tags] = await Promise.all([
				listGroupTree(),
				listStock(groupId),
				listActivities(),
				listGroupProducts(groupId),
				listProductTags()
			]);
			group = tree.find((entry) => entry.id === groupId) ?? null;
			lines = stock;
			productTagLabels.clear();
			productDescriptions.clear();
			for (const product of groupProducts) {
				productTagLabels.set(product.id, tagLabel(product, tags));
				productDescriptions.set(product.id, localize(product.description, ''));
			}
			activities = sortByLocalizedName(activityList, (activity) => activity.title);
			if (movementId) {
				const transactions = await listStockTransactions(groupId);
				const transaction = transactions.find((entry) => entry.id === movementId);
				if (!transaction) throw new Error(m.not_found());
				existingId = transaction.id;
				name = transaction.name;
				activityId = transaction.activity_id ?? '';
				records = transaction.records.map((record) => ({
					product_id: record.product_id,
					amount: record.amount,
					kind: record.kind
				}));
				// A stored movement tells us which kind it is, so opening it always edits it as such.
				if (records.some((record) => PROCUREMENT_KINDS.includes(record.kind))) {
					effectiveMode = 'procurement';
				} else if (records.some((record) => STOCKTAKE_KINDS.includes(record.kind))) {
					effectiveMode = 'stocktake';
				}
			} else if (stocktake) {
				// Counted rows are added one by one as the products are found on the shelves.
				name = { [getLocale()]: m.stock_inventory_movement() };
			}
		} catch (cause) {
			error = frontendError(cause);
		} finally {
			loading = false;
		}
	});

	/** A product's tag is the name of the first of its bookkeeping tags (the base-price split). */
	function tagLabel(product: AdminProduct, tags: AdminProductTag[]): string {
		const tag = tags.find((entry) => entry.id === product.bookkeeping_tag_ids?.[0]);
		if (!tag) return '';
		return localize(tag.name, '') || tag.group_path;
	}

	const productName = $derived(
		new SvelteMap(sortedLines.map((line) => [line.product_id, localize(line.name, '')]))
	);
	const collator = $derived(new Intl.Collator(getLocale(), { numeric: true, sensitivity: 'base' }));

	/** Rows keep their insertion order until a header sorts them; a row without a product is last. */
	function compareRows(
		left: { record: MovementRecord },
		right: { record: MovementRecord }
	): number {
		const leftEmpty = left.record.product_id === '';
		const rightEmpty = right.record.product_id === '';
		// A freshly added row has no product yet and must stay at the bottom (stable sort keeps
		// such rows in the order they were added).
		if (leftEmpty !== rightEmpty) return leftEmpty ? 1 : -1;
		if (sortKey === null) return 0;
		const bySort =
			sortKey === 'tag'
				? collator.compare(
						productTagLabels.get(left.record.product_id) ?? '',
						productTagLabels.get(right.record.product_id) ?? ''
					)
				: 0;
		if (bySort !== 0) return bySort;
		return collator.compare(
			productName.get(left.record.product_id) ?? '',
			productName.get(right.record.product_id) ?? ''
		);
	}

	/** Every kind is one group of rows; a group exists while it has rows. */
	const recordGroups = $derived(
		modeKinds.flatMap((kind) => {
			const rows = records
				.flatMap((record, index) => (record.kind === kind ? [{ record, index }] : []))
				.sort(compareRows);
			return rows.length ? [{ kind, label: KIND_LABELS[kind](), rows }] : [];
		})
	);
	/** A kind can only be created once; afterwards its own button adds rows to the group. */
	const newGroupActions = $derived(
		addActions.filter((action) => !recordGroups.some((entry) => entry.kind === action.kind))
	);
	/** Take-out products not yet in "Lägg tillbaka", in the order they were taken out. */
	const importableTakeOuts = $derived.by(() => {
		if (!modeKinds.includes('take-out') || !modeKinds.includes('put-back')) return [];
		const alreadyPutBack = new Set(
			records.filter((record) => record.kind === 'put-back').map((record) => record.product_id)
		);
		const ids: string[] = [];
		for (const record of records) {
			if (record.kind !== 'take-out' || !record.product_id) continue;
			if (alreadyPutBack.has(record.product_id) || ids.includes(record.product_id)) continue;
			ids.push(record.product_id);
		}
		return ids;
	});

	/** Copies the take-out products into "Lägg tillbaka" with an amount of 0, skipping duplicates. */
	function importTakeOuts(): void {
		const ids = importableTakeOuts;
		if (ids.length === 0) return;
		const firstIndex = records.length;
		records = [
			...records,
			...ids.map((product_id) => ({ product_id, amount: 0, kind: 'put-back' as const }))
		];
		// The imported rows must be visible, so open the group.
		collapsedKinds = collapsedKinds.filter((entry) => entry !== 'put-back');
		focusRow = firstIndex;
	}

	/** Collapsed groups keep their heading but hide their rows, like a file explorer folder. */
	let collapsedKinds = $state<StockRecordKind[]>([]);
	function isCollapsed(kind: StockRecordKind): boolean {
		return collapsedKinds.includes(kind);
	}
	function toggleGroup(kind: StockRecordKind): void {
		collapsedKinds = isCollapsed(kind)
			? collapsedKinds.filter((entry) => entry !== kind)
			: [...collapsedKinds, kind];
	}

	function addRecord(kind: StockRecordKind): void {
		const index = records.length;
		records = [...records, { product_id: '', amount: null, kind }];
		// A row that was just added must be visible, so open its group.
		collapsedKinds = collapsedKinds.filter((entry) => entry !== kind);
		focusRow = index;
	}

	let recordsEl = $state<HTMLElement | null>(null);

	/**
	 * Focus the row a button just added. Runs as an effect (not after `tick`) because the new
	 * group's row only exists once `recordGroups` has re-rendered; `records.length` makes the
	 * effect run again when that happens.
	 */
	let focusRow = $state<number | null>(null);
	$effect(() => {
		const index = focusRow;
		if (index === null || index >= records.length) return;
		const input = recordsEl?.querySelector<HTMLElement>(
			`.stock-record[data-record-index="${index}"] input`
		);
		if (!input) return;
		input.focus();
		focusRow = null;
	});

	// Delegated in an effect rather than in the markup so the wrapper needs no interactive role.
	$effect(() => {
		const el = recordsEl;
		if (!el) return;
		el.addEventListener('keydown', nextBox);
		return () => el.removeEventListener('keydown', nextBox);
	});

	/** Enter inside a row walks the boxes instead of submitting the movement. */
	function nextBox(event: KeyboardEvent): void {
		if (event.key !== 'Enter' || event.isComposing) return;
		const target = event.target;
		if (!(target instanceof HTMLElement)) return;
		// Buttons (e.g. the group's own add button) handle Enter natively.
		if (target.closest('button')) return;
		// Never let Enter submit the movement. The product combobox handles its own Enter:
		// bits-ui ignores it while the list is closed and selects while it is open, so this
		// only moves the focus on.
		event.preventDefault();
		const group = target.closest<HTMLElement>('.record-group');
		// Enter stays inside the group: its boxes in DOM order, then the group's own add button.
		const boxes = group ? [...group.querySelectorAll<HTMLElement>('input, select, textarea')] : [];
		const next = boxes[boxes.indexOf(target) + 1];
		const groupAdd = group?.querySelector<HTMLElement>('.group-add');
		(next ?? groupAdd)?.focus();
	}

	function removeRecord(index: number): void {
		records = records.filter((_, current) => current !== index);
	}

	const salesStockByProduct = $derived(
		new SvelteMap(lines.map((line) => [line.product_id, line.sales_stock]))
	);
	/** Unit of the product, shown inside the amount field. */
	const stockUnitByProduct = $derived(
		new SvelteMap(lines.map((line) => [line.product_id, line.stock_unit]))
	);

	/** Every unit is accounted for in store movements; purchases are recorded, so their sum is not 0. */
	function balanced(total: number): boolean {
		return procurement ? total !== 0 : total === 0;
	}

	const nothingToRecord = $derived(procurement && reconciliation.every((row) => row.total === 0));

	async function replenishSalesStock(): Promise<void> {
		if (!existingId || !confirm(m.stock_replenish_confirm())) return;
		saving = true;
		error = null;
		try {
			const updated = await replenishStockSalesStock(existingId);
			toasts.show('success', m.stock_replenish_done({ count: updated }));
			lines = await listStock(groupId);
		} catch (cause) {
			error = frontendError(cause);
		} finally {
			saving = false;
		}
	}

	const takesOutWithoutActivity = $derived(
		!activityId && records.some((record) => record.kind === 'take-out')
	);

	async function save(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		if (records.length === 0) return;
		if (takesOutWithoutActivity && !confirm(m.stock_take_out_no_activity_confirm())) return;
		saving = true;
		error = null;
		const body: PutStockTransaction = {
			id: existingId ?? crypto.randomUUID(),
			name,
			activity_id: activityId || undefined,
			// An untouched amount field counts as zero for the server.
			records: records.map((record) => ({ ...record, amount: record.amount ?? 0 }))
		};
		try {
			if (existingId) await updateStockTransaction(existingId, body);
			else await createStockTransaction(groupId, body);
			toasts.show('success', m.backend_success());
			await goto(resolve('/stock/[groupId]', { groupId }));
		} catch (cause) {
			error = frontendError(cause);
		} finally {
			saving = false;
		}
	}

	async function removeMovement(): Promise<void> {
		if (!existingId || !confirm(m.delete_stock_transaction_confirm())) return;
		saving = true;
		error = null;
		try {
			await deleteStockTransaction(existingId);
			toasts.show('success', m.backend_success());
			await goto(resolve('/stock/[groupId]', { groupId }));
		} catch (cause) {
			error = frontendError(cause);
		} finally {
			saving = false;
		}
	}
</script>

<header class="page-header">
	<div>
		<p class="eyebrow">{m.nav_stock()} · {group ? localize(group.name, group.path) : ''}</p>
		<h1>
			{existingId
				? m.edit_stock_transaction()
				: stocktake
					? m.stock_inventory()
					: m.new_stock_transaction()}
		</h1>
	</div>
	<div class="toolbar">
		<a class="button-link secondary" href={resolve('/stock/[groupId]', { groupId })}>{m.back()}</a>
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
		{#if existingId}<p class="info-banner">{m.edit_stock_transaction_help()}</p>{/if}
		{#if takesOutWithoutActivity}<p class="info-banner" role="status">
				{m.stock_take_out_no_activity_warning()}
			</p>{/if}

		<section class="card card-pad stack">
			<h2 class="section-title">{m.details()}</h2>
			<LocalizedField
				value={name}
				labelSv={m.name_sv()}
				labelEn={m.name_en()}
				required
				defaultOverrideEnglish={existingId ? undefined : false}
				onchange={(value) => (name = value)} />
			{#if !stocktake}
				<label class="field"
					><span>{m.stock_moved_to_activity()}</span>
					<select bind:value={activityId}>
						<option value="">{m.stock_no_activity()}</option>
						{#if activityId && !activities.some((activity) => activity.id === activityId)}
							<option value={activityId}>{activityId}</option>
						{/if}
						{#each activities as activity (activity.id)}
							<option value={activity.id}>{localize(activity.title, '')}</option>
						{/each}
					</select></label>
			{/if}
		</section>

		<section class="card card-pad stack">
			<div>
				<h2 class="section-title">{m.stock_records()}</h2>
				<p class="muted">
					{procurement
						? m.stock_add_purchase_help()
						: stocktake
							? m.stock_add_stocktake_help()
							: m.stock_add_record_help()}
				</p>
			</div>
			<div class="toolbar wrap">
				{#each newGroupActions as action (action.kind)}
					<button class="button-link secondary" type="button" onclick={() => addRecord(action.kind)}
						>+ {action.label}</button>
				{/each}
				{#if importableTakeOuts.length > 0}
					<button class="button-link secondary" type="button" onclick={importTakeOuts}
						>{m.stock_import_take_outs()}</button>
				{/if}
			</div>
			{#if records.length === 0}
				<p class="empty-state">{m.empty()}</p>
			{/if}
			<div class="record-groups" bind:this={recordsEl}>
				{#each recordGroups as entry (entry.kind)}
					<div class="record-group">
						<div class="toolbar between">
							<h3 class="section-title">
								<button
									class="group-toggle"
									type="button"
									aria-expanded={!isCollapsed(entry.kind)}
									onclick={() => toggleGroup(entry.kind)}>
									{#if isCollapsed(entry.kind)}
										<ChevronRight size={16} />
									{:else}
										<ChevronDown size={16} />
									{/if}
									{entry.label}
								</button>
							</h3>
							<button
								class="button-link secondary group-add"
								type="button"
								onclick={() => addRecord(entry.kind)}>+ {entry.label}</button>
						</div>
						{#if !isCollapsed(entry.kind)}
							<div class="record-rows">
								<div class="stock-record stock-record-head">
									<button
										class="sort-button"
										class:active={sortKey === 'name'}
										type="button"
										onclick={() => (sortKey = sortKey === 'name' ? null : 'name')}
										>{m.product()}</button>
									<span></span>
									<button
										class="sort-button"
										class:active={sortKey === 'tag'}
										type="button"
										onclick={() => (sortKey = sortKey === 'tag' ? null : 'tag')}>{m.tag()}</button>
									<span>{stocktake ? m.stock_counted_amount() : m.amount()}</span>
									<span></span>
								</div>
								{#each entry.rows as row (row.index)}
									<div class="stock-record" data-record-index={row.index}>
										<SearchSelect
											label={m.product()}
											showLabel={false}
											value={row.record.product_id}
											options={productOptions}
											onchange={(product_id) => (row.record.product_id = product_id)} />
										<span
											class="row-description"
											title={productDescriptions.get(row.record.product_id) ?? ''}
											>{productDescriptions.get(row.record.product_id) || '\u00a0'}</span>
										<span class="pill row-tag"
											>{productTagLabels.get(row.record.product_id) || '\u00a0'}</span>
										<label class="field"
											><span class="visually-hidden"
												>{stocktake ? m.stock_counted_amount() : m.amount()}</span>
											<div class="amount-input">
												<input
													type="number"
													step="1"
													inputmode="numeric"
													aria-label={stocktake ? m.stock_counted_amount() : m.amount()}
													bind:value={row.record.amount}
													onchange={(event) => {
														const typed = event.currentTarget.valueAsNumber;
														row.record.amount = Number.isFinite(typed) ? Math.round(typed) : null;
													}} />
												<span class="amount-unit" aria-hidden="true"
													>{stockUnitByProduct.get(row.record.product_id) ?? ''}</span>
											</div></label>
										<button
											class="button-link secondary danger-button row-remove"
											type="button"
											onclick={() => removeRecord(row.index)}>{m.remove()}</button>
									</div>
								{/each}
							</div>
						{/if}
					</div>
				{/each}
			</div>
		</section>

		{#if reconciliation.length > 0 && !stocktake}
			<section class="card card-pad stack">
				<div>
					<h2 class="section-title">{m.stock_reconciliation()}</h2>
					<p class="muted">
						{procurement ? m.stock_reconciliation_purchase_help() : m.stock_reconciliation_help()}
					</p>
				</div>
				{#if nothingToRecord}
					<p class="info-banner" role="status">{m.stock_reconciliation_purchase_empty()}</p>
				{/if}
				<div class="table-scroll">
					<table class="data-table">
						<thead>
							<tr>
								<th>{m.product()}</th>
								{#if procurement}
									<th class="numeric">{m.stock_refund()}</th>
									<th class="numeric">{m.stock_purchase()}</th>
								{:else}
									<th class="numeric">{m.stock_take_out()}</th>
									<th class="numeric">{m.stock_sales()}</th>
									<th class="numeric">{m.stock_put_back()}</th>
									<th class="numeric">{m.stock_balance()}</th>
									<th class="numeric">{m.stock_sales_refund()}</th>
								{/if}
								<th class="numeric">{m.stock_available()}</th>
								<th class="numeric">{m.stock_reconciliation_total()}</th>
							</tr>
						</thead>
						<tbody>
							{#each reconciliation as row (row.productId)}
								<tr>
									<td>{row.name}</td>
									{#if procurement}
										<td class="numeric">{row.supplierReturn}</td>
										<td class="numeric">{row.purchased}</td>
									{:else}
										<td class="numeric">{row.takeOut}</td>
										<td class="numeric">{row.sold}</td>
										<td class="numeric">{row.putBack}</td>
										<td class="numeric">{row.balance}</td>
										<td class="numeric">{row.salesRefund}</td>
									{/if}
									<td class="numeric">{salesStockByProduct.get(row.productId) ?? '∞'}</td>
									<td class="numeric" class:stock-matches={balanced(row.total)}>
										{row.total}
										{#if balanced(row.total)}<span aria-hidden="true"> ✓</span>{/if}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				{#if procurement && existingId}
					<div class="toolbar">
						<button
							class="button-link secondary"
							type="button"
							disabled={saving}
							title={m.stock_replenish_help()}
							onclick={() => void replenishSalesStock()}>{m.stock_replenish()}</button>
					</div>
					<p class="muted">{m.stock_replenish_help()}</p>
				{/if}
			</section>
		{/if}

		{#if existingId}
			<section class="card card-pad stack">
				<h2 class="section-title">{m.stock_export()}</h2>
				<p class="muted">{m.stock_export_help()}</p>
				<ExportPdf
					kind="stock"
					{groupId}
					transactionId={existingId}
					fileName={`stock-{existingId}.pdf`} />
			</section>
		{/if}

		<div class="editor-action-dock">
			{#if existingId}
				<button
					class="button-link secondary"
					type="button"
					disabled={saving || records.length > 0}
					title={records.length > 0 ? m.delete_stock_transaction_unavailable() : undefined}
					onclick={() => void removeMovement()}>{m.delete_stock_transaction()}</button>
			{/if}
			<button class="button-link" type="submit" disabled={saving || records.length === 0}
				>{saving ? m.saving() : m.save()}</button>
		</div>
	</form>
{/if}

<style>
	.record-groups {
		display: grid;
		gap: 1.75rem;
	}
	.record-group {
		display: grid;
		gap: 0.75rem;
	}
	.record-rows {
		display: grid;
		gap: 0.35rem;
	}
	.stock-record {
		display: grid;
		/* Content-independent tracks: the header's empty cells must not change the column widths,
		   so every column has a min of 0 and the remove column is a fixed width. */
		grid-template-columns: minmax(0, 2fr) minmax(0, 1.5fr) minmax(0, 1fr) minmax(0, 1fr) 6rem;
		gap: 1rem;
		align-items: end;
	}
	.stock-record > * {
		min-width: 0;
	}
	.row-description {
		/* block (not flex) so `text-overflow` can add the ellipsis; stretch matches the row height,
		   i.e. the product dropdown's box */
		align-self: stretch;
		min-width: 0;
		overflow: hidden;
		border: 1px solid #3a403c;
		border-radius: 4px;
		padding: 4.3px 8px;
		color: #969d98;
		/* Same font size as the fields: the box must match their height. */
		font-size: 0.87rem;
		font-weight: 450;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	/* The wrapper is the box: the input flexes and the unit takes only its own width, so no
	   hard-coded padding is needed to keep them apart. */
	.amount-input {
		display: flex;
		align-items: center;
		width: 100%;
		border: 1px solid #3a403c;
		border-radius: 4px;
		background: #141715;
	}
	.amount-input:focus-within {
		outline: 3px solid rgb(143 153 147 / 0.18);
		border-color: #7f8983;
	}
	.amount-input input {
		flex: 1;
		min-width: 0;
		border: 0;
		padding-left: 4px;
		padding-right: 4px;
		/* rtl puts the native number spinners on the left; the value is right-aligned next to the unit */
		direction: rtl;
		text-align: right;
		background: transparent;
	}
	.amount-input input:focus {
		outline: none;
		border-color: transparent;
	}
	.amount-unit {
		flex: none;
		padding: 0 8px 0 4px;
		color: #969d98;
		font-size: 0.82rem;
		font-weight: 450;
		pointer-events: none;
	}
	/* The remove button must not drive the row height: shrink it and let it stretch to the row. */
	.row-remove {
		align-self: stretch;
		width: 100%;
		padding-block: 4.3px;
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
		text-decoration: underline;
	}
	.row-tag {
		/* Same box as the fields next to it (padding, border, font) so the row lines up exactly;
		   a non-breaking space keeps an empty tag the same height as a filled one. */
		align-self: end;
		display: flex;
		align-items: center;
		border: 1px solid transparent;
		padding: 4.3px 8px;
		width: 100%;
		min-width: 0;
		font-size: 0.87rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.group-toggle {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 0;
		border: 0;
		color: inherit;
		background: transparent;
		cursor: pointer;
	}
	.stock-record-head {
		color: #d0d4d1;
		font-size: 0.87rem;
		font-weight: 650;
	}
	.table-scroll {
		overflow-x: auto;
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
	.numeric {
		text-align: right;
	}
	.stock-matches {
		color: #7fb98a;
		font-weight: 650;
	}
	@media (max-width: 800px) {
		.stock-record {
			grid-template-columns: 1fr;
		}
	}
</style>
