<script lang="ts">
	import { beforeNavigate, goto } from '$app/navigation';
	import { inventoryGroupKey } from '$lib/active-group';
	import { resolve } from '$app/paths';
	import {
		deleteProduct,
		getMe,
		getProduct,
		getActivity,
		listActivityProducts,
		listAddons,
		listGroupProducts,
		listGroupTree,
		listProductTags,
		listSalesTargets,
		listStock,
		listStockTransactions,
		saveAddon,
		saveProduct
	} from '$lib/api/admin';
	import { frontendError } from '$lib/api/client';
	import type {
		AdminProduct,
		AdminProductTag,
		AdminSalesTarget,
		AvailableAddon,
		Group,
		PutProduct
	} from '$lib/api/types';
	import DateTimePicker from '$lib/components/DateTimePicker.svelte';
	import GroupTreePicker from '$lib/components/GroupTreePicker.svelte';
	import HelpTip from '$lib/components/HelpTip.svelte';
	import LocalizedField from '$lib/components/LocalizedField.svelte';
	import MoneyInput from '$lib/components/MoneyInput.svelte';
	import SearchSelect from '$lib/components/SearchSelect.svelte';
	import { administrableGroups, resolveActiveGroup } from '$lib/active-group';
	import { copiedLocalizedTitle, dateTime, kronor, localize, sortByLocalizedName } from '$lib/i18n';
	import { uploadImage } from '$lib/image';
	import * as m from '$lib/paraglide/messages';
	import { OPEN_END, emptyProduct, linkedAddons, productBody, releaseMissed } from '$lib/product';
	import { rememberProductView, storedProductView } from '$lib/product-view';
	import { stockRealDelta } from '$lib/stock-kinds';
	import { createDietaryPreferencesAddon } from '$lib/ticket-presets';
	import {
		defaultTransferGroups,
		hasTransferWindow,
		sameGroups,
		TRANSFER_START,
		TRANSFER_STOP
	} from '$lib/transfer-settings';
	import { toasts } from '$lib/toasts.svelte';
	import { ArrowLeft, LayoutList, Plus, Trash2, Wine } from '@lucide/svelte';
	import { Switch } from '@svar-ui/svelte-core';

	let {
		id,
		activityId,
		/** Existing product to prefill a new one from. */
		copyId = null,
		/** Managing group preselected on the products page (used for new products only). */
		groupId = '',
		/** The activity's placeholder product (`activity_visibility`) becomes a real ticket on save. */
		convertToTicket = false,
		/** Offer a dropdown that switches to a reduced form with only the essential fields. */
		showViewPicker = false
	}: {
		id: string | null;
		activityId: string;
		copyId?: string | null;
		convertToTicket?: boolean;
		groupId?: string;
		showViewPicker?: boolean;
	} = $props();

	/** Visual-only reduced form: Details, stock unit, alcohol content and bookkeeping tags. */
	// Only the initial view matters: the picker owns the choice after that.
	// svelte-ignore state_referenced_locally
	let viewChoice = $state<'full' | 'simplified'>(
		showViewPicker && storedProductView() === 'simplified' ? 'simplified' : 'full'
	);
	function chooseView(view: 'full' | 'simplified'): void {
		viewChoice = view;
		rememberProductView(view);
		// The stored specialisation follows the chosen view, so reopening the product keeps it.
		const change: Partial<PutProduct> = {
			ui_specialization: view === 'simplified' ? 'alcohol' : ''
		};
		// Alcohol products are normally always available; the full view keeps its counted default.
		if (!isTicket) change.sales_stock = view === 'simplified' ? INFINITE_STOCK : 0;
		update(change);
	}
	let loading = $state(true);
	let saving = $state(false);
	let error = $state<string | null>(null);
	let invalidField = $state<string | null>(null);
	let groups = $state<Group[]>([]);
	let salesTargets = $state<AdminSalesTarget[]>([]);
	let productTags = $state<AdminProductTag[]>([]);
	let availableAddons = $state<AvailableAddon[]>([]);
	/** Activity whose add-on set this product draws from (empty for item products). */
	let addonActivityId = $state('');
	let groupProducts = $state<AdminProduct[]>([]);
	let original = $state<AdminProduct | null>(null);
	/** Physical-stock history of the edited product, newest movement first. */
	type HistoryEntry = {
		id: string;
		time: string;
		name: Record<string, string>;
		delta: number;
		/** Physical stock right after this movement. */
		stockAfter: number;
	};
	let history = $state<HistoryEntry[]>([]);
	let loadingHistory = $state(false);
	const showHistory = $derived(original?.kind === 'normal');
	let form = $state<PutProduct>(emptyProduct());
	let savedSnapshot = $state('');
	let allowNavigation = $state(false);
	let baseGroups = $state<string[]>([]);
	// True when the recipient groups differ from the base ticket's buyers (shown as a hint).
	let transferCustomized = $state(false);
	// The activity's base ticket (open to everyone who can see the activity); other kinds are reserved.
	let isBaseTicket = $state(false);
	/** Items default to no sales window (always on sale); editable with a toggle. */
	let setSalesWindow = $state(false);
	/** The base ticket must be given an explicit sales start before its first save. */
	let salesStartChosen = $state(true);
	let abvDraft = $state('');
	let abvFocused = $state(false);
	let abvInvalid = $state(false);

	const isTicket = $derived(form.kind === 'ticket');
	const kindLabel = $derived(
		form.kind === 'ticket'
			? m.product_kind_ticket()
			: form.kind === 'questionnaire'
				? m.product_kind_questionnaire()
				: form.kind === 'activityvisibility'
					? m.product_kind_visibility()
					: m.product_kind_normal()
	);
	const emptyName = $derived(
		form.kind === 'ticket'
			? m.empty_ticket()
			: form.kind === 'questionnaire'
				? m.empty_questionnaire()
				: m.empty_product()
	);
	/** The reduced (alcohol) view only applies to non-ticket products; ticket kinds never use it. */
	const simplifiedView = $derived(viewChoice === 'simplified' && !isTicket);
	/** `i32::MAX` — anything above 1e9 means "unlimited stock". Tickets always sell a fixed count. */
	const INFINITE_STOCK = 2_147_483_647;
	const infiniteStock = $derived(!isTicket && (form.sales_stock ?? 0) > 1_000_000_000);
	/** A zero-length transfer window means transfers are turned off. */
	const transfersEnabled = $derived(
		new Date(form.resale_stop).getTime() > new Date(form.resale_start).getTime()
	);
	/** Ticket transfers default to an unrestricted window, hidden behind a toggle. */
	const transferWindowLimited = $derived(hasTransferWindow(form.resale_start, form.resale_stop));
	const managedStock = $derived(form.sales_stock !== undefined);
	const salesStartLocked = $derived(
		original?.kind === 'ticket' && Boolean(original?.tickets_been_released)
	);
	const salesTargetOptions = $derived(
		salesTargets.map((target) => ({
			id: target.id,
			label: `${target.group_path} · ${localize(target.group_name, '')}`
		}))
	);
	const duplicateInternalIds = $derived.by(() => {
		const internalId = form.store_internal_id?.trim();
		if (!internalId) return [];
		return groupProducts.filter(
			(product) => product.id !== id && product.store_internal_id?.trim() === internalId
		);
	});
	$effect(() => {
		const group = form.group_id;
		if (!group) return;
		listGroupProducts(group)
			.then((list) => (groupProducts = list))
			.catch(() => (groupProducts = []));
	});
	$effect(() => {
		if (!abvFocused) abvDraft = formatAbv(form.store_alcohol_by_volume);
	});
	const sortedAddons = $derived(sortByLocalizedName(availableAddons, (addon) => addon.name));
	/** The product's price is split over product tags on its base-price add-on. */
	const productTagOptions = $derived(
		productTags.map((tag) => ({
			id: tag.id,
			label: `${tag.group_path} · ${localize(tag.name, '') || tag.id}`
		}))
	);
	const bookkeepingTotal = $derived(
		form.bookkeeping_prices.reduce((sum, price) => sum + (Number.isFinite(price) ? price : 0), 0)
	);
	const bookkeepingValid = $derived(
		form.bookkeeping_tag_ids.length === form.bookkeeping_prices.length &&
			form.bookkeeping_tag_ids.every(Boolean) &&
			form.bookkeeping_prices.every((price) => Number.isSafeInteger(price) && price >= 0) &&
			bookkeepingTotal === form.price
	);
	/** Add-ons live on the activity's set (tickets) or on the product's own set (everything else). */
	const addonOwner = $derived(
		isTicket
			? addonActivityId
				? { activityId: addonActivityId }
				: null
			: original && form.kind !== 'questionnaire'
				? { productId: original.id }
				: null
	);
	const hasDietaryPreferences = $derived(
		availableAddons.some((addon) => addon.is_dietary_preferences)
	);
	const dirty = $derived(savedSnapshot !== '' && serialize() !== savedSnapshot);
	/** Activity the editor was opened from (or, for ticket kinds, the product's activity). */
	const backActivityId = $derived(activityId || (isTicket ? (form.activity_ids[0] ?? '') : ''));
	/** Items/questionnaires return to the activity's Linking tab; tickets to its Tickets tab. */
	const backUrl = $derived(
		backActivityId
			? form.kind === 'normal' || form.kind === 'questionnaire'
				? resolve('/activities/[id]?tab=products', { id: backActivityId })
				: resolve('/activities/[id]?tab=tickets', { id: backActivityId })
			: resolve('/products')
	);
	const duplicateUrl = $derived.by(() => {
		if (!id) return '';
		const parts = [`copy=${encodeURIComponent(id)}`];
		if (activityId) parts.push(`activity=${encodeURIComponent(activityId)}`);
		if (groupId) parts.push(`group=${encodeURIComponent(groupId)}`);
		return `${resolve('/products/new')}?${parts.join('&')}`;
	});
	/** Picture shown for the current image id (either the stored one or a fresh upload). */
	const imageUrl = $derived(
		original?.image_url && original.image_id === form.image_id ? original.image_url : null
	);

	beforeNavigate(({ cancel, willUnload }) => {
		if (!dirty || allowNavigation) return;
		if (willUnload) {
			cancel();
			return;
		}
		if (!confirm(m.unsaved_changes())) cancel();
	});

	$effect(() => {
		const identity = { id, activityId, copyId };
		void load(identity.id, identity.activityId, identity.copyId);
	});

	function setBookkeeping(tagIds: string[], prices: number[]): void {
		update({ bookkeeping_tag_ids: tagIds, bookkeeping_prices: prices });
	}

	function formatAbv(ppm: number | undefined): string {
		if (ppm === undefined) return '';
		return String(ppm / 10_000);
	}

	function parseAbv(input: string): number | undefined | null {
		const trimmed = input.trim().replaceAll(' ', '');
		if (!trimmed) return undefined;
		if (!/^\d+(?:[.,]\d*)?$|^[.,]\d+$/.test(trimmed)) return null;
		const value = Number(trimmed.replace(',', '.'));
		if (!Number.isFinite(value) || value < 0) return null;
		return Math.round(value * 10_000);
	}

	function changeAbv(event: Event): void {
		const input = event.currentTarget as HTMLInputElement;
		abvDraft = input.value;
		const ppm = parseAbv(abvDraft);
		abvInvalid = ppm === null;
		if (ppm === null) return;
		update({ store_alcohol_by_volume: ppm });
	}

	function blurAbv(): void {
		abvFocused = false;
		const ppm = parseAbv(abvDraft);
		if (ppm === null) return;
		abvInvalid = false;
		abvDraft = formatAbv(ppm ?? form.store_alcohol_by_volume);
	}

	function setPrice(price: number): void {
		// A single tag always carries the whole price; a split is left alone.
		if (form.bookkeeping_prices.length > 1) {
			update({ price });
			return;
		}
		const tagId = form.bookkeeping_tag_ids[0] ?? defaultBookkeepingTag(productTags);
		// A free product may book nothing at all, which is all that is possible without tags.
		if (!tagId) {
			update({ price });
			return;
		}
		update({ price, bookkeeping_tag_ids: [tagId], bookkeeping_prices: [price] });
	}

	/** Bookkeeping tags whose name mentions tickets, longest first. */
	function defaultBookkeepingTag(tags: AdminProductTag[]): string {
		const nameOf = (tag: AdminProductTag): string =>
			[tag.name.sv, tag.name.en].filter(Boolean).join(' ');
		const ticketTags = tags.filter((tag) => /ticket|biljett/i.test(nameOf(tag)));
		const pool = ticketTags.length > 0 ? ticketTags : tags;
		return [...pool].sort((left, right) => nameOf(right).length - nameOf(left).length)[0]?.id ?? '';
	}

	function setTransfers(enabled: boolean): void {
		if (!enabled) {
			update({ resale_start: TRANSFER_START, resale_stop: TRANSFER_START });
			return;
		}
		const start = new Date();
		const stop = new Date(start.getTime() + 365 * 86_400_000);
		const change: Partial<PutProduct> = isTicket
			? { resale_start: TRANSFER_START, resale_stop: TRANSFER_STOP }
			: { resale_start: start.toISOString(), resale_stop: stop.toISOString() };
		if (isTicket && form.transfer_group_ids.length === 0 && baseGroups.length > 0) {
			change.transfer_group_ids = defaultTransferGroups(baseGroups);
			transferCustomized = false;
		}
		update(change);
	}

	function setTransferWindowLimited(limited: boolean): void {
		if (!limited) {
			update({ resale_start: TRANSFER_START, resale_stop: TRANSFER_STOP });
			return;
		}
		const start = new Date();
		const stop = new Date(start.getTime() + 30 * 86_400_000);
		update({ resale_start: start.toISOString(), resale_stop: stop.toISOString() });
	}

	function endSalesNow(): void {
		update({ sales_stop: new Date().toISOString() });
	}

	function setSalesWindowEnabled(enabled: boolean): void {
		setSalesWindow = enabled;
		if (enabled) {
			const start = new Date();
			const stop = new Date(start.getTime() + 365 * 86_400_000);
			update({ sales_start: start.toISOString(), sales_stop: stop.toISOString() });
		} else {
			const start = new Date(0);
			update({ sales_start: start.toISOString(), sales_stop: OPEN_END });
		}
	}

	/** Movements that changed the physical stock of the product, newest first. */
	async function loadHistory(product: AdminProduct): Promise<void> {
		if (product.kind !== 'normal') return;
		loadingHistory = true;
		try {
			const [transactions, stockLines] = await Promise.all([
				listStockTransactions(product.group_id),
				listStock(product.group_id)
			]);
			const movements = transactions
				.flatMap((transaction) => {
					const records = transaction.records.filter((record) => record.product_id === product.id);
					if (records.length === 0) return [];
					const delta = records.reduce(
						(sum, record) => sum + stockRealDelta(record.kind, record.amount),
						0
					);
					// Sales only move the sellable stock, so they leave the physical stock unchanged.
					if (delta === 0) return [];
					return [{ id: transaction.id, time: transaction.time, name: transaction.name, delta }];
				})
				.sort((left, right) => right.time.localeCompare(left.time));
			// Walk back from the current stock to get the level after each movement.
			let stock = stockLines.find((line) => line.product_id === product.id)?.stock_real ?? 0;
			history = movements.map((movement) => {
				const stockAfter = stock;
				stock -= movement.delta;
				return { ...movement, stockAfter };
			});
		} catch (cause) {
			error = frontendError(cause);
		} finally {
			loadingHistory = false;
		}
	}

	function serialize(): string {
		return JSON.stringify(form);
	}

	async function load(
		productId: string | null,
		linkedActivityId: string,
		copiedProductId: string | null = null
	): Promise<void> {
		loading = true;
		error = null;
		history = [];
		try {
			const [groupTree, targets, tags, me] = await Promise.all([
				listGroupTree(),
				listSalesTargets(),
				listProductTags(),
				getMe()
			]);
			groups = groupTree;
			salesTargets = targets;
			productTags = tags;
			const defaultGroup =
				groupId ||
				resolveActiveGroup(inventoryGroupKey, groupTree, me.admin_group_ids) ||
				administrableGroups(groupTree, me.admin_group_ids)[0]?.id ||
				'';
			form = emptyProduct(targets[0]?.id ?? '', linkedActivityId || undefined, defaultGroup);
			original = null;
			salesStartChosen = true;
			setSalesWindow = false;
			let effectiveActivityId = linkedActivityId;
			let copiedSource: AdminProduct | null = null;
			if (copiedProductId) {
				// Duplicating keeps the owner, links and prices; the name is marked so the copy is
				// recognizable.
				copiedSource = await getProduct(copiedProductId);
				effectiveActivityId = copiedSource.activity_ids[0] ?? '';
				form = { ...productBody(copiedSource, []), name: copiedLocalizedTitle(copiedSource.name) };
				if (form.kind === 'normal') setSalesWindow = form.sales_stop < OPEN_END;
			} else if (productId) {
				const product = await getProduct(productId);
				original = product;
				void loadHistory(product);
				effectiveActivityId = product.activity_ids[0] ?? '';
				form = productBody(product, []);
				if (form.kind === 'normal') setSalesWindow = form.sales_stop < OPEN_END;
			} else {
				// New items are always on sale unless a window is turned on.
				if (form.kind === 'normal') {
					form = {
						...form,
						sales_start: new Date(0).toISOString(),
						sales_stop: OPEN_END,
						resale_start: new Date().toISOString(),
						resale_stop: new Date().toISOString()
					};
				} else {
					form = {
						...form,
						resale_start: TRANSFER_START,
						resale_stop: TRANSFER_STOP
					};
				}
			}
			baseGroups = [];
			addonActivityId = '';
			const becomesTicket =
				form.kind === 'ticket' ||
				(Boolean(original) && convertToTicket && original?.kind === 'activityvisibility');
			if (effectiveActivityId && becomesTicket) {
				addonActivityId = effectiveActivityId;
				const [activity, products, addons] = await Promise.all([
					getActivity(effectiveActivityId),
					listActivityProducts(effectiveActivityId),
					listAddons({ activityId: effectiveActivityId })
				]);
				availableAddons = addons;
				const base = products.find((product) => product.id === activity.base_ticket);
				isBaseTicket = original?.id === activity.base_ticket;
				baseGroups = [...(base?.allowed_group_ids ?? [])];
				if (original) {
					form = productBody(original, linkedAddons(original, addons));
					if (convertToTicket && original.kind === 'activityvisibility') {
						form = { ...form, kind: 'ticket', max_uses: 1, stock_unit: 'st' };
						if (isBaseTicket) salesStartChosen = false;
					}
				} else if (copiedSource) form.addons = linkedAddons(copiedSource, addons);
				else {
					form.sales_target_id = base?.sales_target_id ?? form.sales_target_id;
					form.group_id = activity.sales_target_group_id;
					form.tickets_guaranteed = !isBaseTicket;
					form.transfer_group_ids = defaultTransferGroups(baseGroups);
					// Ticket sales end two days before the activity starts by default.
					const defaultStop = new Date(new Date(activity.time_start).getTime() - 2 * 86_400_000);
					if (defaultStop.getTime() > new Date(form.sales_start).getTime()) {
						form.sales_stop = defaultStop.toISOString();
					}
				}
			} else if (becomesTicket) {
				// A ticket without an activity has no add-on set to draw from.
				availableAddons = [];
			} else {
				// Every non-ticket product only sees its own add-ons, never the activity's.
				availableAddons = productId ? await listAddons({ productId }) : [];
				if (original) form = productBody(original, linkedAddons(original, availableAddons));
			}
			if (!original && !copiedSource) {
				const defaultTag = defaultBookkeepingTag(productTags);
				if (defaultTag) {
					form.bookkeeping_tag_ids = [defaultTag];
					form.bookkeeping_prices = [form.price];
				}
			}
			// Ticket kinds never use the reduced (alcohol) view, even when copied from a product.
			if (isTicket) {
				viewChoice = 'full';
				form = { ...form, ui_specialization: '' };
			} else if (original || copiedSource) {
				// Existing products reload the view saved in `ui_specialization`.
				viewChoice = form.ui_specialization === 'alcohol' ? 'simplified' : 'full';
			} else {
				// A new product created in the alcohol view records the choice and defaults to
				// unlimited stock, since alcohol products are normally always available.
				form = {
					...form,
					ui_specialization: viewChoice === 'simplified' ? 'alcohol' : '',
					...(viewChoice === 'simplified' ? { sales_stock: INFINITE_STOCK } : {})
				};
			}
			transferCustomized = !sameGroups(form.transfer_group_ids, baseGroups);
			savedSnapshot = serialize();
		} catch (cause) {
			error = frontendError(cause);
		} finally {
			loading = false;
		}
	}

	function update(change: Partial<PutProduct>): void {
		form = { ...form, ...change };
	}

	async function chooseImage(event: Event): Promise<void> {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		error = null;
		try {
			update({ image_id: await uploadImage(file) });
		} catch (cause) {
			error = frontendError(cause);
		} finally {
			input.value = '';
		}
	}

	function isWithinBase(groupId: string): boolean {
		const group = groups.find((item) => item.id === groupId);
		return baseGroups.some((baseId) => {
			if (baseId === groupId) return true;
			const base = groups.find((item) => item.id === baseId);
			return !!group && !!base && group.path.startsWith(`${base.path}.`);
		});
	}

	type ValidationIssue = { field: string | null; message: string };

	function validate(): ValidationIssue | null {
		if (!form.name.sv.trim()) return { field: m.name_sv(), message: m.required_fields() };
		if (!form.name.en.trim()) return { field: m.name_en(), message: m.required_fields() };
		if (!Number.isSafeInteger(form.price) || form.price < 0)
			return { field: m.base_price(), message: m.money_input_invalid() };
		if (!form.group_id) return { field: null, message: m.required_fields() };
		if (!form.sales_target_id) return { field: m.sales_target(), message: m.required_fields() };
		if (!bookkeepingValid)
			return { field: m.bookkeeping(), message: m.addon_bookkeeping_invalid() };
		if (isTicket && isBaseTicket && !salesStartChosen) {
			return { field: null, message: m.ticket_sales_start_required() };
		}
		if (abvInvalid) return { field: null, message: m.abv_invalid() };
		if (new Date(form.sales_stop) <= new Date(form.sales_start)) {
			return { field: null, message: m.ticket_dates_order() };
		}
		if (transfersEnabled && new Date(form.resale_stop) <= new Date(form.resale_start)) {
			return { field: null, message: m.ticket_dates_order() };
		}
		if (form.max_uses < 1) return { field: m.max_uses(), message: m.required_fields() };
		// Only extra ticket kinds are limited to the base ticket's buyers; the base ticket itself is free to change.
		if (
			isTicket &&
			!isBaseTicket &&
			form.allowed_group_ids.some((groupId) => !isWithinBase(groupId))
		)
			return { field: m.allowed_groups(), message: m.ticket_groups_subset_error() };
		return null;
	}

	/** Creates a text-only dietary-preference add-on and links it to this product. */
	async function addDietaryPreferences(): Promise<void> {
		if (!addonOwner || saving) return;
		saving = true;
		error = null;
		try {
			const addon = createDietaryPreferencesAddon();
			await saveAddon(addonOwner, addon);
			availableAddons = [...availableAddons, addon];
			update({ addons: [...form.addons, structuredClone(addon)] });
			toasts.show('success', m.backend_success());
		} catch (cause) {
			error = frontendError(cause);
		} finally {
			saving = false;
		}
	}

	async function submit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		saving = true;
		error = null;
		invalidField = null;
		try {
			const issue = validate();
			if (issue) {
				invalidField = issue.field;
				error = issue.message;
				toasts.show('error', issue.message);
				return;
			}
			const productId = id ?? crypto.randomUUID();
			const body = $state.snapshot(form);
			if (isTicket) {
				body.sales_stock ??= 0;
				body.stock_unit = 'st';
				body.max_uses = 1;
				body.tickets_guaranteed = !isBaseTicket;
			}
			await saveProduct(productId, body);
			form = body;
			savedSnapshot = serialize();
			if (!id) {
				allowNavigation = true;
				const parts = [];
				if (activityId) parts.push(`activity=${encodeURIComponent(activityId)}`);
				if (groupId) parts.push(`group=${encodeURIComponent(groupId)}`);
				const query = parts.length ? `?${parts.join('&')}` : '';
				// eslint-disable-next-line svelte/no-navigation-without-resolve -- the route is resolved, the query is appended
				await goto(`${resolve('/products/[id]', { id: productId })}${query}`, {
					replaceState: true
				});
			}
		} catch (cause) {
			error = frontendError(cause);
		} finally {
			saving = false;
		}
	}

	async function remove(): Promise<void> {
		if (!id || !confirm(m.delete_product_confirm())) return;
		saving = true;
		error = null;
		try {
			await deleteProduct(id);
			allowNavigation = true;
			await goto(backUrl);
		} catch (cause) {
			error = frontendError(cause);
		} finally {
			saving = false;
		}
	}
</script>

<div class="editor-layout" class:with-history={showHistory}>
	<header class="page-header edit-page-header">
		<div>
			<p class="eyebrow">{m.products()}</p>
			<h1>{kindLabel} · {localize(form.name, '').trim() || emptyName}</h1>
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
	{:else}
		<form class="stack" class:simplified-form={simplifiedView} novalidate onsubmit={submit}>
			<div class="editor-columns" class:with-history={showHistory}>
				<div class="stack editor-sections">
					{#if error}<p class="error-banner" role="alert">{error}</p>{/if}
					{#if original && releaseMissed(original)}
						<p class="warning-banner" role="alert">
							<strong>{m.release_missed_title()}</strong>
							{m.release_missed_help({ time: dateTime(original.sales_start) })}
						</p>
					{/if}

					{#if showViewPicker && !isTicket}
						<div class="view-picker" role="group" aria-label={m.view_mode()}>
							<button
								type="button"
								class="view-option"
								class:active={!simplifiedView}
								aria-pressed={!simplifiedView}
								onclick={() => chooseView('full')}>
								<LayoutList size={20} />
								<span>{m.view_full()}</span>
							</button>
							<button
								type="button"
								class="view-option"
								class:active={simplifiedView}
								aria-pressed={simplifiedView}
								onclick={() => chooseView('simplified')}>
								<Wine size={20} />
								<span>{m.view_simplified()}</span>
							</button>
						</div>
					{/if}

					{#if !simplifiedView}
						<section class="card card-pad stack">
							<h2>{m.product_type_and_owner()}</h2>
							<div class="grid-2">
								<p>
									{m.product_kind()}: {isTicket ? m.product_kind_ticket() : m.product_kind_normal()}
								</p>
								<div class="field" class:field-error={invalidField === m.sales_target()}>
									<SearchSelect
										label={m.sales_target()}
										value={form.sales_target_id}
										options={salesTargetOptions}
										onchange={(id) => update({ sales_target_id: id })} />
								</div>
							</div>
							{#if form.activity_ids.length === 0}
								<p class="muted">{m.store_product()}</p>
							{/if}
						</section>
					{/if}

					<section class="card card-pad stack details-section">
						<h2>{m.details()}</h2>
						<LocalizedField
							value={form.name}
							labelSv={m.name_sv()}
							labelEn={m.name_en()}
							required
							errorSv={invalidField === m.name_sv()}
							errorEn={invalidField === m.name_en()}
							hideEnglish={simplifiedView}
							onchange={(name) => update({ name })} />
						<LocalizedField
							value={form.description}
							labelSv={m.description_sv()}
							labelEn={m.description_en()}
							multiline
							hideEnglish={simplifiedView}
							onchange={(description) => update({ description })} />
						<div class="field">
							<span>{m.product_picture()}</span>
							{#if imageUrl}
								<img class="product-picture" src={imageUrl} alt={m.product_picture()} />
							{/if}
							<input
								type="file"
								accept="image/jpeg,image/png,image/webp,image/avif,image/svg+xml"
								onchange={(event) => void chooseImage(event)} />
							{#if form.image_id && !imageUrl}<span class="success-banner">{m.image_ready()}</span
								>{/if}
							{#if form.image_id}
								<button
									class="button-link secondary"
									type="button"
									onclick={() => update({ image_id: undefined })}
									>{m.product_picture_remove()}</button>
							{/if}
						</div>
						<MoneyInput
							label={m.base_price()}
							value={form.price}
							error={invalidField === m.base_price()}
							onchange={(price) => setPrice(price ?? 0)} />
					</section>

					{#if !simplifiedView}
						<section class="card card-pad stack">
							{#if isTicket}
								<h2>{m.sales_window()}</h2>
							{:else}
								<label class="switch-field">
									<Switch
										value={setSalesWindow}
										onchange={({ value }) => setSalesWindowEnabled(value)} />
									<span>{m.sales_window_toggle()}</span>
								</label>
							{/if}
							{#if isTicket || setSalesWindow}
								{#if !isTicket}<h2>{m.sales_window()}</h2>{/if}
								<div class="date-range">
									<DateTimePicker
										label={m.available_from()}
										value={form.sales_start}
										disabled={salesStartLocked}
										error={isTicket && isBaseTicket && !salesStartChosen}
										onchange={(sales_start) => {
											salesStartChosen = true;
											update({ sales_start });
										}} />
									<DateTimePicker
										label={m.available_until()}
										value={form.sales_stop}
										error={new Date(form.sales_stop) <= new Date(form.sales_start)}
										onchange={(sales_stop) => update({ sales_stop })} />
								</div>
								{#if isTicket && isBaseTicket && !salesStartChosen}
									<p class="field-warning" role="alert">{m.ticket_sales_start_required()}</p>
								{/if}
								{#if salesStartLocked}<p class="muted">{m.sales_start_locked()}</p>{/if}
								{#if id && !isTicket}
									<div>
										<button
											class="button-link secondary"
											type="button"
											disabled={saving}
											onclick={endSalesNow}>{m.end_sales_now()}</button>
									</div>
								{/if}
							{/if}
						</section>
					{/if}

					{#if !simplifiedView}
						<section class="card card-pad stack">
							<h2>{m.transfer_settings()}</h2>
							<label class="switch-field">
								<Switch value={transfersEnabled} onchange={({ value }) => setTransfers(value)} />
								<span>{m.allow_transfers()}</span>
							</label>
							<p class="muted">{m.allow_transfers_help()}</p>
							{#if transfersEnabled}
								{#if isTicket}
									<label class="switch-field">
										<Switch
											value={transferWindowLimited}
											onchange={({ value }) => setTransferWindowLimited(value)} />
										<span>{m.limit_transfer_window()}</span>
									</label>
								{/if}
								{#if !isTicket || transferWindowLimited}
									<div class="date-range">
										<DateTimePicker
											label={m.transfer_from()}
											value={form.resale_start}
											onchange={(resale_start) => update({ resale_start })} />
										<DateTimePicker
											label={m.transfer_until()}
											value={form.resale_stop}
											error={new Date(form.resale_stop) <= new Date(form.resale_start)}
											onchange={(resale_stop) => update({ resale_stop })} />
									</div>
								{/if}
								{#if !isTicket}
									<GroupTreePicker
										title={m.transfer_groups()}
										{groups}
										selectedIds={form.transfer_group_ids}
										inheritDescendants
										onchange={(transfer_group_ids) => update({ transfer_group_ids })} />
									<p class="muted">{m.transfer_groups_descendants()}</p>
								{:else}
									<p class="muted">{m.transfer_defaults_explanation()}</p>
									{#if transferCustomized}
										<GroupTreePicker
											title={m.transfer_groups()}
											{groups}
											selectedIds={form.transfer_group_ids}
											inheritDescendants
											onchange={(transfer_group_ids) => update({ transfer_group_ids })} />
										<p class="muted">{m.transfer_groups_descendants()}</p>
										<button
											class="button-link secondary"
											type="button"
											onclick={() => {
												update({ transfer_group_ids: defaultTransferGroups(baseGroups) });
												transferCustomized = false;
											}}>{m.reset_transfer_groups()}</button>
									{:else}
										<p>{m.transfer_groups_using_defaults()}</p>
										<button
											class="button-link secondary"
											type="button"
											onclick={() => (transferCustomized = true)}>{m.customize_transfers()}</button>
									{/if}
								{/if}
							{:else}
								<p class="muted">{m.transfers_disabled_help()}</p>
							{/if}
						</section>
					{/if}

					<section class="card card-pad stack stock-section">
						<h2>{m.stock()}</h2>
						{#if isTicket}<p class="muted">{m.ticket_settings_stock_help()}</p>{/if}
						{#if !isTicket}<p class="muted">{m.stock_real_manage_hint()}</p>{/if}
						{#if !isTicket}
							<label class="switch-field">
								<Switch
									value={managedStock}
									onchange={({ value }) =>
										update({
											sales_stock: value ? Math.max(form.sales_stock ?? 0, 0) : undefined
										})} />
								<span>{m.stock_managed()}</span>
							</label>
						{/if}
						{#if managedStock && !isTicket}
							<label class="switch-field" title={m.stock_infinite_help()}>
								<Switch
									value={infiniteStock}
									onchange={({ value }) => update({ sales_stock: value ? INFINITE_STOCK : 0 })} />
								<span>{m.stock_infinite()}</span>
							</label>
							<small class="muted">{m.stock_infinite_help()}</small>
						{/if}
						<div class="grid-2">
							{#if (managedStock || isTicket) && !infiniteStock && !simplifiedView}
								<label class="field"
									><span
										>{m.stock_available_units({
											unit: isTicket ? 'st' : form.stock_unit || 'st'
										})}</span>
									<input
										type="number"
										min="0"
										value={form.sales_stock ?? 0}
										oninput={(event) =>
											update({ sales_stock: event.currentTarget.valueAsNumber })} /></label>
							{/if}
							{#if !isTicket}
								{#if simplifiedView}
									<div class="field">
										<span>{m.stock_unit()}</span>
										<div class="unit-choices" role="group" aria-label={m.stock_unit()}>
											{#each ['g', 'st'] as unit (unit)}
												<button
													type="button"
													class="unit-choice"
													class:active={form.stock_unit === unit}
													aria-pressed={form.stock_unit === unit}
													onclick={() => update({ stock_unit: unit })}>{unit}</button>
											{/each}
										</div>
									</div>
								{:else}
									<label class="field"
										><span>{m.stock_unit()}</span>
										<input type="text" bind:value={form.stock_unit} /></label>
								{/if}
								{#if !simplifiedView}
									<MoneyInput
										label={m.value_per_unit()}
										suffix={m.currency_per_unit({ unit: form.stock_unit || 'st' })}
										precision={6}
										value={form.stock_price}
										onchange={(stock_price) => update({ stock_price: stock_price ?? 0 })} />
									<HelpTip text={m.max_uses_help()}>
										<label class="field" class:field-error={invalidField === m.max_uses()}
											><span>{m.max_uses()}</span>
											<input
												type="number"
												min="1"
												aria-invalid={invalidField === m.max_uses()}
												bind:value={form.max_uses} /></label>
									</HelpTip>
								{/if}
							{/if}
						</div>
					</section>

					<section class="card card-pad stack">
						<h2>{isTicket ? m.store_physical_sales() : m.store_and_bookkeeping()}</h2>
						{#if !simplifiedView}
							<div class="switch-group">
								<label class="switch-field">
									<Switch
										value={form.store_general_sales}
										onchange={({ value }) => update({ store_general_sales: value })} />
									<span>{isTicket ? m.store_physical_sales() : m.store_general_sales()}</span>
								</label>
								{#if !isTicket}
									<label class="switch-field">
										<Switch
											value={form.store_online_self_serve}
											onchange={({ value }) => update({ store_online_self_serve: value })} />
										<span>{m.store_online_self_serve()}</span>
									</label>
								{/if}
							</div>
						{/if}
						{#if !simplifiedView}
							{#if !isTicket}
								<p class="muted">{m.stock_sales_activity_only_note()}</p>
							{/if}
							<div class="toolbar between">
								<div>
									<h3 class="section-title">{m.bookkeeping()}</h3>
									<p class="muted">{m.bookkeeping_report_help()}</p>
									<p class="muted">
										{m.bookkeeping_total({
											total: kronor(bookkeepingTotal),
											price: kronor(form.price)
										})}
									</p>
								</div>
								<button
									type="button"
									class="button-link secondary"
									disabled={saving || productTags.length === 0}
									onclick={() =>
										setBookkeeping(
											[
												...form.bookkeeping_tag_ids,
												form.bookkeeping_tag_ids[0] ?? defaultBookkeepingTag(productTags)
											],
											[...form.bookkeeping_prices, 0]
										)}><Plus size={16} />{m.add_bookkeeping_category()}</button>
							</div>
						{/if}
						{#if !simplifiedView && !bookkeepingValid}<p class="muted">
								{m.addon_bookkeeping_invalid()}
							</p>{/if}
						{#each form.bookkeeping_tag_ids as tagId, index (index)}
							<div class="bookkeeping-row" class:field-error={invalidField === m.bookkeeping()}>
								<SearchSelect
									label={m.bookkeeping_category()}
									showLabel={false}
									value={tagId}
									options={productTagOptions}
									onchange={(id) =>
										setBookkeeping(
											form.bookkeeping_tag_ids.map((item, i) => (i === index ? id : item)),
											form.bookkeeping_prices
										)} />
								{#if !simplifiedView}
									<MoneyInput
										label={m.bookkeeping_amount()}
										value={form.bookkeeping_prices[index]}
										onchange={(price) =>
											setBookkeeping(
												form.bookkeeping_tag_ids,
												form.bookkeeping_prices.map((item, i) =>
													i === index ? (price ?? Number.NaN) : item
												)
											)} />
								{/if}
								{#if form.bookkeeping_tag_ids.length > 1}
									<button
										type="button"
										class="icon-button danger-button"
										aria-label={m.remove()}
										disabled={saving}
										onclick={() =>
											setBookkeeping(
												form.bookkeeping_tag_ids.filter((_, i) => i !== index),
												form.bookkeeping_prices.filter((_, i) => i !== index)
											)}><Trash2 size={16} /></button>
								{/if}
							</div>
						{/each}
						{#if !isTicket}<div class="grid-2">
								{#if !simplifiedView}
									<label class="field"
										><span>{m.store_internal_id()}</span>
										<input type="text" bind:value={form.store_internal_id} />
										{#if duplicateInternalIds.length > 0}
											<small class="field-warning" role="alert"
												>{m.store_internal_id_duplicate({
													names: duplicateInternalIds
														.map((product) => localize(product.name, '') || product.id)
														.join(', ')
												})}</small>
										{/if}</label>
								{/if}
								<label class="field" class:field-error={abvInvalid}
									><span>{m.store_alcohol_by_volume()}</span>
									<input
										type="text"
										inputmode="decimal"
										value={abvDraft}
										onfocus={() => (abvFocused = true)}
										oninput={changeAbv}
										onblur={blurAbv} />
									{#if abvInvalid}<small class="money-error">{m.abv_invalid()}</small>{/if}</label>
							</div>{/if}
					</section>

					{#if isTicket && !simplifiedView}
						<section class="card card-pad stack">
							<h2>{m.ticket_settings()}</h2>
							{#if !isBaseTicket}
								<p class="info-banner" role="status">{m.tickets_reserved_help()}</p>
							{/if}
							<label class="switch-field">
								<Switch
									value={form.tickets_require_other}
									onchange={({ value }) => update({ tickets_require_other: value })} />
								<span>{m.tickets_require_other()}</span>
							</label>
							<small class="muted">{m.tickets_require_other_help()}</small>
							<p class="muted">{m.ticket_per_user_in_activity()}</p>
						</section>
					{/if}

					{#if !simplifiedView}
						<section class="card card-pad stack">
							{#if isTicket || form.store_online_self_serve}
								<GroupTreePicker
									title={m.allowed_groups()}
									{groups}
									selectedIds={form.allowed_group_ids}
									inheritDescendants
									error={invalidField === m.allowed_groups()}
									onchange={(allowed_group_ids) => update({ allowed_group_ids })} />
								<p class="muted">{m.allowed_groups_help()}</p>
								{#if isTicket}<p class="muted">{m.tickets_group_vs_invites_help()}</p>{/if}
							{:else}
								<p class="muted">{m.allowed_groups_self_serve_help()}</p>
							{/if}
						</section>
					{/if}

					{#if !simplifiedView && form.kind !== 'questionnaire'}
						<section class="card card-pad stack">
							<div class="section-heading">
								<h2>{m.addons()}</h2>
								{#if addonOwner}
									<a
										class="button-link secondary"
										href={addonOwner.activityId
											? resolve(`/addons/new?activity=${addonOwner.activityId}`)
											: resolve(`/addons/new?product=${addonOwner.productId}`)}>{m.new_addon()}</a>
									{#if !hasDietaryPreferences}
										<button
											class="button-link secondary"
											type="button"
											disabled={saving}
											onclick={() => void addDietaryPreferences()}
											>{m.add_dietary_preferences()}</button>
									{/if}
								{/if}
							</div>
							{#each sortedAddons as addon (addon.id)}
								<div class="addon-row">
									<label class="switch-field">
										<input
											type="checkbox"
											checked={form.addons.some((item) => item.id === addon.id)}
											onchange={(event) => {
												const checked = event.currentTarget.checked;
												const remaining = form.addons.filter((item) => item.id !== addon.id);
												update({
													addons: checked ? [...remaining, structuredClone(addon)] : remaining
												});
											}} />
										<span>{localize(addon.name)}</span>
									</label>
									{#if addonOwner}
										<a
											class="button-link secondary"
											href={addonOwner.activityId
												? resolve(`/addons/[id]?activity=${addonOwner.activityId}`, {
														id: addon.id
													})
												: resolve(`/addons/[id]?product=${addonOwner.productId}`, { id: addon.id })}
											>{m.edit()}</a>
									{/if}
								</div>
							{:else}
								<p class="empty-state">
									{addonOwner ? m.empty() : m.addons_save_product_first()}
								</p>
							{/each}
						</section>
					{/if}
				</div>
				{#if showHistory}
					<div class="history-slot">
						<aside class="card card-pad stack history-panel">
							<h2 class="section-title">{m.stock_history()}</h2>
							{#if loadingHistory}
								<div class="loader"></div>
							{:else if history.length === 0}
								<p class="empty-state">{m.empty()}</p>
							{:else}
								<ul class="list history-list">
									{#each history as entry (entry.id)}
										<li>
											<div class="list-main">
												<strong
													><a
														href={resolve('/stock/[groupId]/movements/[movementId]', {
															groupId: original?.group_id ?? '',
															movementId: entry.id
														})}>{localize(entry.name, '') || m.empty()}</a
													></strong>
												<span>{dateTime(entry.time)}</span>
											</div>
											<span class="history-side">
												<span
													class="history-delta"
													class:added={entry.delta > 0}
													class:removed={entry.delta < 0}>
													{entry.delta > 0 ? '+' : ''}{entry.delta}
													{form.stock_unit || 'st'}
												</span>
												<span class="history-stock">
													{m.stock_after()}: {entry.stockAfter}
													{form.stock_unit || 'st'}
												</span>
											</span>
										</li>
									{/each}
								</ul>
							{/if}
						</aside>
					</div>
				{/if}
			</div>
			<div class="editor-action-dock">
				{#if id}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the route is resolved, the query is appended -->
					<a class="button-link secondary" href={duplicateUrl}>{m.product_duplicate()}</a>
					<button
						class="button-link secondary danger-button"
						type="button"
						disabled={saving}
						onclick={() => void remove()}>
						<Trash2 size={17} />
						{m.delete_product()}
					</button>
				{/if}
				<button class="button-link" type="submit" disabled={saving}
					>{saving ? m.saving() : m.save()}</button>
			</div>
		</form>
	{/if}
</div>

<style>
	.editor-layout {
		display: grid;
		gap: 18px;
		align-items: start;
	}
	/* The editor keeps the width it had before (the capped page content, minus its 40px padding on
	   each side); the history card fills whatever space is left to the right. */
	:global(.content:has(.editor-columns.with-history)) {
		max-width: none;
	}
	.editor-layout > .page-header {
		/* the grid gap plus this keeps the old 28px spacing under the header */
		margin-bottom: 10px;
	}
	.editor-layout.with-history {
		grid-template-columns: minmax(0, calc(130ch - 80px)) minmax(18rem, 1fr);
	}
	.editor-layout.with-history > .page-header {
		grid-column: 1;
		margin-bottom: 0;
	}
	.editor-layout.with-history > form,
	.editor-layout.with-history > .center-stage {
		grid-column: 1 / -1;
	}
	/* The save dock lines up with the Back button (right edge of the editor column). */
	.editor-layout.with-history > form {
		grid-template-columns: minmax(0, calc(130ch - 80px)) minmax(18rem, 1fr);
	}
	.editor-layout.with-history > form > .editor-action-dock {
		grid-column: 1;
	}
	.editor-layout.with-history > form > .editor-columns {
		grid-column: 1 / -1;
	}
	/* Inside the form: sections on the left, history on the right; the save dock stays below both,
	   so the history card ends with the last section card. */
	.editor-columns {
		display: grid;
	}
	.editor-columns.with-history {
		grid-template-columns: minmax(0, calc(130ch - 80px)) minmax(18rem, 1fr);
		gap: 18px;
		align-items: stretch;
	}
	/* The slot does not contribute height: the sections set the height and the card fills it
	   exactly, scrolling its list instead of stretching the row. */
	.history-slot {
		position: relative;
	}
	.history-slot > .history-panel {
		position: absolute;
		inset: 0;
	}
	.history-panel {
		/* stretched to the editor column, so top and bottom line up with it; heading on top and the
		   list fills the rest and scrolls when it grows */
		grid-template-rows: auto minmax(0, 1fr);
		overflow: hidden;
	}
	.history-list {
		min-height: 0;
		overflow-y: auto;
		/* a list is a grid too: keep its rows at their natural height and scroll instead */
		align-content: start;
		/* keep the scrollbar clear of the row content */
		padding-right: 10px;
	}
	.history-side {
		display: grid;
		gap: 2px;
		justify-items: end;
	}
	.history-stock {
		color: #969d98;
		font-size: 0.75rem;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
	.history-delta {
		white-space: nowrap;
		font-weight: 650;
		font-variant-numeric: tabular-nums;
	}
	.history-delta.added {
		color: #7fb98a;
	}
	.history-delta.removed {
		color: #e0aaa4;
	}
	@media (max-width: 1100px) {
		:global(.content:has(.editor-columns.with-history)) {
			max-width: 130ch;
		}
		.editor-layout.with-history {
			grid-template-columns: 1fr;
		}
		.editor-columns.with-history,
		.editor-layout.with-history > form {
			grid-template-columns: 1fr;
		}
		.history-slot > .history-panel {
			position: static;
		}
	}
	/* The view picker is one full-width rounded box: its options sit next to each other, divided
	   by a line. */
	.view-picker {
		display: flex;
		width: 100%;
		overflow: hidden;
		border: 1px solid #303531;
		border-radius: 12px;
		background: #141715;
	}
	.view-option {
		display: flex;
		flex: 1 1 0;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 6px;
		border: 0;
		border-radius: 0;
		padding: 10px 16px;
		color: #bfc5c1;
		background: transparent;
		font-size: 0.9rem;
		font-weight: 500;
		line-height: 1.15;
		cursor: pointer;
		transition:
			background-color 0.15s ease,
			color 0.15s ease;
	}
	.view-option + .view-option {
		border-left: 1px solid #303531;
	}
	.view-option:hover {
		background: #20241f;
		color: #e4e7e5;
	}
	.view-option:focus-visible {
		outline: 2px solid #7f8983;
		outline-offset: -2px;
	}
	.view-option.active {
		background: #292e2b;
		color: #e4e7e5;
		font-weight: 700;
	}
	.product-picture {
		max-width: 220px;
		border-radius: 0.5rem;
	}
	.unit-choices {
		display: flex;
		gap: 6px;
	}
	.unit-choice {
		min-width: 3.2rem;
		border: 1px solid #3a403c;
		border-radius: 4px;
		padding: 4.3px 8px;
		color: #e4e7e5;
		background: #141715;
		font-weight: 450;
		cursor: pointer;
	}
	.unit-choice.active {
		border-color: #7f8983;
		background: #292e2b;
		font-weight: 650;
	}
	/* Simplified view: details and stock sit side by side inside the sections column, every other
	   section spans both columns. */
	.simplified-form .editor-sections {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
	/* Keep the cards equal height, but don't spread the Lager fields down the card. */
	.simplified-form .stock-section {
		align-content: start;
	}
	.addon-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	.simplified-form .editor-sections > :not(.details-section):not(.stock-section) {
		grid-column: 1 / -1;
	}
	@media (max-width: 620px) {
		.simplified-form .editor-sections {
			grid-template-columns: 1fr;
		}
	}
</style>
