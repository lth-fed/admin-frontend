import type { StockRecordKind } from './api/types';
import * as m from '$lib/paraglide/messages';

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

/** Localized name of a stock record kind. */
export function stockKindLabel(kind: StockRecordKind): string {
	return KIND_LABELS[kind]();
}

/**
 * Signed effect a record has on the physical stock (`stock_real`), mirroring the backend:
 * take-outs and supplier refunds remove, put-backs/purchases add and a stocktake's adjustment is
 * already signed. Sales (and their refunds) only move the sellable `sales_stock`, and a balance is
 * accounted for in the take-out, so they leave `stock_real` untouched.
 */
export function stockRealDelta(kind: StockRecordKind, amount: number): number {
	switch (kind) {
		case 'put-back':
		case 'purchase':
		case 'inventory':
			return amount;
		case 'take-out':
		case 'refund':
			return -amount;
		default:
			return 0;
	}
}
