<script lang="ts">
	import * as m from '$lib/paraglide/messages';

	type Row = {
		productId: string;
		name: string;
		takeOut: number;
		sold: number;
		putBack: number;
		balance: number;
		salesRefund: number;
		supplierReturn: number;
		purchased: number;
		total: number;
	};

	let {
		rows,
		procurement,
		nothingToRecord,
		existingId,
		saving,
		available,
		onreplenish
	}: {
		rows: Row[];
		procurement: boolean;
		nothingToRecord: boolean;
		existingId: string | null;
		saving: boolean;
		/** Sellable stock of a product; missing means unlimited. */
		available: (productId: string) => number | undefined;
		onreplenish: () => void;
	} = $props();

	/** Every unit is accounted for in store movements; purchases are recorded, so their sum is not 0. */
	function balanced(total: number): boolean {
		return procurement ? total !== 0 : total === 0;
	}
</script>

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
				{#each rows as row (row.productId)}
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
						<td class="numeric">{available(row.productId) ?? '∞'}</td>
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
				onclick={() => onreplenish()}>{m.stock_replenish()}</button>
		</div>
		<p class="muted">{m.stock_replenish_help()}</p>
	{/if}
</section>

<style>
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
</style>
