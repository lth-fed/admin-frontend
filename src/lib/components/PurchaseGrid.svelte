<script lang="ts">
	import type { Group, PurchasedTicket, PurchaseKind } from '$lib/api/types';
	import PurchaseItemCell from '$lib/components/PurchaseItemCell.svelte';
	import PurchaseRefundCell from '$lib/components/PurchaseRefundCell.svelte';
	import { kronor, localize } from '$lib/i18n';
	import * as m from '$lib/paraglide/messages';
	import { Grid, WillowDark } from '@svar-ui/svelte-grid';
	import type { IColumnConfig, IRow } from '@svar-ui/svelte-grid';
	import { SvelteMap } from 'svelte/reactivity';

	let {
		purchases,
		kinds,
		groups = [],
		view = 'buyers',
		onRefund
	}: {
		purchases: PurchasedTicket[];
		kinds: PurchaseKind[];
		groups?: Group[];
		view?: 'buyers' | 'breakdown' | 'memberships';
		onRefund?: (purchaseId: string, message?: string) => Promise<void>;
	} = $props();

	const kindsById = $derived(new Map(kinds.map((kind) => [kind.ticket_kind_id, kind])));
	const ownerNamesById = $derived(
		new Map(purchases.map((ticket) => [ticket.owner_id, ticket.owner_name]))
	);
	const columns = $derived<IColumnConfig[]>(
		view === 'memberships'
			? [
					{ id: 'item', header: m.memberships(), treetoggle: true, flexgrow: 2, width: 230 },
					{ id: 'type', header: m.purchase_type(), flexgrow: 1, width: 130 },
					{ id: 'count', header: m.members(), width: 100 }
				]
			: [
					{
						id: 'item',
						header: m.purchase_item(),
						treetoggle: true,
						flexgrow: 2,
						width: 230,
						cell: PurchaseItemCell
					},
					{ id: 'type', header: m.purchase_type(), flexgrow: 1, width: 130 },
					{ id: 'ticketKind', header: m.ticket_kind(), flexgrow: 1, width: 160 },
					{ id: 'count', header: m.purchase_count(), width: 100 },
					{ id: 'total', header: m.purchase_total(), width: 130 },
					...(view === 'buyers' && onRefund
						? [{ id: 'refund', header: m.refund(), width: 130, cell: PurchaseRefundCell }]
						: [])
				]
	);

	function normalizedName(name: { sv?: string; en?: string }): string {
		return (name.sv || name.en || '')
			.normalize('NFKD')
			.replace(/[\u0300-\u036f]/g, '')
			.toLocaleLowerCase('sv')
			.replace(/[^a-z0-9]/g, '');
	}

	function userLabel(id: string, name?: string): string {
		return name ? `${name} · ${id}` : id;
	}

	function ownerLabel(id: string): string {
		return userLabel(id, ownerNamesById.get(id));
	}

	/** The selected options of a purchased add-on paired with the prices they were sold for. */
	function selectedOptionPrices(
		answer: PurchasedTicket['addons'][number]
	): { idx: number; price: number }[] {
		return answer.selected_options.map((idx, position) => ({
			idx,
			price: answer.selected_options_prices[position] ?? 0
		}));
	}

	/** What the sale brought the sales target group; price edits and resales don't change it. */
	function purchasePrice(ticket: PurchasedTicket): number {
		return ticket.addons.reduce(
			(sum, answer) => sum + answer.selected_options_prices.reduce((prices, p) => prices + p, 0),
			0
		);
	}

	/** The price snapshotted in the base-price add-on, falling back to the whole purchase. */
	function basePrice(ticket: PurchasedTicket): number {
		const base = ticket.addons.find((answer) => answer.is_base_price);
		return base?.selected_options_prices[0] ?? purchasePrice(ticket);
	}

	function ticketChildren(ticket: PurchasedTicket, kind: PurchaseKind): IRow[] {
		return ticket.addons.flatMap((answer) => {
			if (answer.is_base_price) return [];
			const addon = kind.available_addons.find((item) => item.id === answer.addon_id);
			if (!addon) return [];
			const rows: IRow[] = selectedOptionPrices(answer).flatMap(({ idx, price }) => {
				const option = addon.options.find((item) => item.idx === idx);
				if (!option) return [];
				return [
					{
						id: `${ticket.id}:option:${addon.id}:${option.idx}`,
						item: `${localize(addon.name)}: ${localize(option.name)}`,
						type: m.addon_option(),
						count: 1,
						total: kronor(price)
					}
				];
			});
			if (answer.selected_text.trim()) {
				rows.push({
					id: `${ticket.id}:text:${addon.id}`,
					item: `${localize(addon.name)}: ${answer.selected_text.trim()}`,
					type: m.text_response(),
					count: 1,
					total: kronor(0)
				});
			}
			return rows;
		});
	}

	function buildBuyerRows(): IRow[] {
		const byOwner = new SvelteMap<string, PurchasedTicket[]>();
		for (const ticket of purchases) {
			byOwner.set(ticket.owner_id, [...(byOwner.get(ticket.owner_id) ?? []), ticket]);
		}
		return [...byOwner.entries()]
			.sort(([left], [right]) => ownerLabel(left).localeCompare(ownerLabel(right)))
			.map(([ownerId, tickets]) => ({
				id: `buyer:${ownerId}`,
				item: ownerLabel(ownerId),
				type: m.ticket_holder(),
				count: tickets.length,
				total: kronor(tickets.reduce((sum, ticket) => sum + purchasePrice(ticket), 0)),
				open: false,
				data: tickets.flatMap((ticket) => {
					const kind = kindsById.get(ticket.ticket_kind_id);
					if (!kind) return [];
					return [
						{
							id: `ticket:${ticket.id}`,
							item: localize(kind.ticket_kind_name),
							type: m.base_ticket(),
							count: 1,
							total: kronor(purchasePrice(ticket)),
							purchaseId: ticket.id,
							refunded: ticket.refunded,
							refund: onRefund,
							open: false,
							data: ticketChildren(ticket, kind)
						}
					];
				})
			}));
	}

	type Breakdown = { id: string; item: string; type: string; buyers: IRow[]; total: number };
	type AddonBreakdown = Breakdown & { key: string; answers: SvelteMap<string, Breakdown> };
	type AddonExport = {
		name: string;
		answers: { name: string; ticketKind: string; count: number }[];
	};

	function buildBreakdownRows(): IRow[] {
		const baseKinds = new SvelteMap<string, Breakdown>();
		const addons = new SvelteMap<string, AddonBreakdown>();

		for (const ticket of purchases) {
			// Refunded purchases are invalid; keep them visible only in the buyer list.
			if (ticket.refunded) continue;
			const kind = kindsById.get(ticket.ticket_kind_id);
			if (!kind) continue;
			const base = baseKinds.get(kind.ticket_kind_id) ?? {
				id: `base:${kind.ticket_kind_id}`,
				item: localize(kind.ticket_kind_name),
				type: m.base_ticket(),
				buyers: [],
				total: 0
			};
			const price = basePrice(ticket);
			base.total += price;
			base.buyers.push({
				id: `${base.id}:buyer:${ticket.id}`,
				item: ownerLabel(ticket.owner_id),
				ticketKind: localize(kind.ticket_kind_name),
				type: m.ticket_holder(),
				count: 1,
				total: kronor(price)
			});
			baseKinds.set(kind.ticket_kind_id, base);

			for (const answer of ticket.addons) {
				if (answer.is_base_price) continue;
				const addon = kind.available_addons.find((item) => item.id === answer.addon_id);
				if (!addon) continue;
				const addonKey = normalizedName(addon.name);
				const addonRow = addons.get(addonKey) ?? {
					id: `addon:${addonKey}`,
					key: addonKey,
					item: localize(addon.name),
					type: m.addons(),
					buyers: [],
					total: 0,
					answers: new SvelteMap<string, Breakdown>()
				};
				for (const { idx, price: optionPrice } of selectedOptionPrices(answer)) {
					const option = addon.options.find((item) => item.idx === idx);
					if (!option) continue;
					const optionKey = `option:${normalizedName(option.name)}`;
					const optionRow = addonRow.answers.get(optionKey) ?? {
						id: `${addonRow.id}:option:${optionKey}`,
						item: localize(option.name),
						type: m.addon_option(),
						buyers: [],
						total: 0
					};
					optionRow.total += optionPrice;
					optionRow.buyers.push({
						id: `${optionRow.id}:buyer:${ticket.id}`,
						item: ownerLabel(ticket.owner_id),
						ticketKind: localize(kind.ticket_kind_name),
						type: m.ticket_holder(),
						count: 1,
						total: kronor(optionPrice)
					});
					addonRow.answers.set(optionKey, optionRow);
					addonRow.total += optionPrice;
				}
				const selectedText = answer.selected_text.trim();
				if (selectedText) {
					const answerKey = `text:${selectedText}`;
					const textRow = addonRow.answers.get(answerKey) ?? {
						id: `${addonRow.id}:text:${selectedText}`,
						item: selectedText,
						type: m.text_response(),
						buyers: [],
						total: 0
					};
					textRow.buyers.push({
						id: `${textRow.id}:buyer:${ticket.id}`,
						item: ownerLabel(ticket.owner_id),
						ticketKind: localize(kind.ticket_kind_name),
						type: m.ticket_holder(),
						count: 1,
						total: kronor(0)
					});
					addonRow.answers.set(answerKey, textRow);
				}
				addons.set(addonKey, addonRow);
			}
		}

		const baseChildren = [...baseKinds.values()].map((row) => ({
			...row,
			count: row.buyers.length,
			total: kronor(row.total),
			open: false,
			data: row.buyers
		}));
		const baseTotal = [...baseKinds.values()].reduce((sum, row) => sum + row.total, 0);
		const rows: IRow[] = baseChildren.length
			? [
					{
						id: 'base-tickets',
						item: m.base_tickets(),
						type: m.base_ticket(),
						count: purchases.length,
						total: kronor(baseTotal),
						open: false,
						data: baseChildren
					}
				]
			: [];
		const sortedAddons = [...addons.values()].sort((a, b) => a.item.localeCompare(b.item));
		for (const addon of sortedAddons) {
			const answers = [...addon.answers.values()].map((answer) => ({
				...answer,
				count: answer.buyers.length,
				total: kronor(answer.total),
				open: false,
				data: answer.buyers
			}));
			const addonExport: AddonExport = {
				name: addon.item,
				answers: [...addon.answers.values()].flatMap((answer) => {
					const counts = new SvelteMap<string, number>();
					for (const buyer of answer.buyers) {
						const ticketKind = String(buyer.ticketKind ?? '');
						counts.set(ticketKind, (counts.get(ticketKind) ?? 0) + 1);
					}
					return [...counts].map(([ticketKind, count]) => ({
						name: answer.item,
						ticketKind,
						count
					}));
				})
			};
			rows.push({
				id: addon.id,
				item: addon.item,
				type: addon.type,
				count: answers.reduce((sum, answer) => sum + answer.count, 0),
				total: kronor(addon.total),
				open: false,
				data: answers,
				csvExports: [
					{
						kind: 'totals',
						label: m.export_addon_totals({ addon: addon.item }),
						run: () => exportAddonCsv(addonExport)
					},
					{
						kind: 'users',
						label: m.export_addon_users({ addon: addon.item }),
						run: () => exportAddonUsersCsv(addon.key, addon.item)
					}
				]
			});
		}
		return rows;
	}

	function csvCell(value: string | number): string {
		return `"${String(value).replaceAll('"', '""')}"`;
	}

	function exportAddonCsv(addon: AddonExport): void {
		const csv = [
			[m.addon_option(), m.ticket_kind(), m.purchase_count()].map(csvCell).join(','),
			...addon.answers.map((answer) =>
				[answer.name, answer.ticketKind, answer.count].map(csvCell).join(',')
			)
		].join('\r\n');
		downloadCsv(csv, `${fileSlug(addon.name) || 'addon'}-answers.csv`);
	}

	function exportAddonUsersCsv(addonKey: string, addonName: string): void {
		const rows: string[][] = [];
		for (const ticket of purchases) {
			const kind = kindsById.get(ticket.ticket_kind_id);
			if (!kind) continue;
			const selectedAnswers: string[] = [];
			for (const answer of ticket.addons) {
				const addon = kind.available_addons.find((item) => item.id === answer.addon_id);
				if (!addon || normalizedName(addon.name) !== addonKey) continue;
				selectedAnswers.push(
					...addon.options
						.filter((option) => answer.selected_options.includes(option.idx))
						.map((option) => localize(option.name))
				);
				if (answer.selected_text.trim()) selectedAnswers.push(answer.selected_text.trim());
			}
			if (selectedAnswers.length)
				rows.push([
					ticket.owner_name,
					ticket.owner_id,
					localize(kind.ticket_kind_name),
					selectedAnswers.join(' | ')
				]);
		}
		rows.sort((left, right) => left[0].localeCompare(right[0]) || left[1].localeCompare(right[1]));
		const csv = [[m.csv_name(), m.user_id(), m.ticket_kind(), m.csv_addon_options()], ...rows]
			.map((row) => row.map(csvCell).join(','))
			.join('\r\n');
		downloadCsv(csv, `${fileSlug(addonName) || 'addon'}-users.csv`);
	}

	function fileSlug(value: string): string {
		return value
			.normalize('NFKD')
			.replace(/[\u0300-\u036f]/g, '')
			.toLocaleLowerCase('sv')
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-|-$/g, '');
	}

	function downloadCsv(csv: string, fileName: string): void {
		const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
		const url = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = url;
		link.download = fileName;
		document.body.append(link);
		link.click();
		link.remove();
		URL.revokeObjectURL(url);
	}

	function buildMembershipRows(): IRow[] {
		const groupsById = new Map(groups.map((group) => [group.id, group]));
		const ownersByGroupId = new SvelteMap<string, SvelteMap<string, true>>();
		for (const purchase of purchases) {
			if (purchase.refunded) continue;
			for (const groupId of new Set(purchase.owner_memberships)) {
				if (!groupsById.has(groupId)) continue;
				const owners = ownersByGroupId.get(groupId) ?? new SvelteMap<string, true>();
				owners.set(purchase.owner_id, true);
				ownersByGroupId.set(groupId, owners);
			}
		}

		return [...ownersByGroupId.entries()]
			.sort(([leftId], [rightId]) => {
				const left = groupsById.get(leftId)!;
				const right = groupsById.get(rightId)!;
				return localize(left.name, left.path).localeCompare(localize(right.name, right.path));
			})
			.map(([groupId, owners]) => {
				const group = groupsById.get(groupId)!;
				return {
					id: `membership:${group.id}`,
					item: localize(group.name, group.path),
					type: m.membership(),
					count: owners.size,
					open: false,
					data: [...owners.keys()]
						.sort((left, right) => ownerLabel(left).localeCompare(ownerLabel(right)))
						.map((ownerId) => ({
							id: `membership:${group.id}:owner:${ownerId}`,
							item: ownerLabel(ownerId),
							type: m.ticket_holder(),
							count: 1
						}))
				};
			});
	}

	const rows = $derived.by(() => {
		if (view === 'buyers') return buildBuyerRows();
		if (view === 'breakdown') return buildBreakdownRows();
		return buildMembershipRows();
	});
</script>

{#if rows.length === 0}
	<p class="empty-state">{m.empty()}</p>
{:else}
	<div class="purchase-grid">
		<WillowDark>
			<Grid data={rows} {columns} tree select={false} />
		</WillowDark>
	</div>
{/if}
