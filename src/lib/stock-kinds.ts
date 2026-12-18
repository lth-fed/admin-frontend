import type { StockRecordKind } from './api/types';
import * as m from '$lib/paraglide/messages';

const KIND_LABELS: Record<StockRecordKind, () => string> = {
	purchase: m.stock_purchase,
	'supplier-return': m.stock_refund,
	'take-out': m.stock_take_out,
	'put-back': m.stock_put_back,
	sold: m.stock_sales,
	'sold-refund': m.stock_sales_refund,
	loss: m.stock_balance,
	stocktake: m.stock_inventory
};

/** Localized name of a stock record kind. */
export function stockKindLabel(kind: StockRecordKind): string {
	return KIND_LABELS[kind]();
}

/**
 * Signed effect a record has on the physical stock (`stock_real`), mirroring the backend:
 * purchases, put-backs and a stocktake's (already signed) adjustment add, while take-outs, supplier
 * returns and losses remove. Sales (and their refunds) only move the sellable `sales_stock`, so
 * they leave `stock_real` untouched.
 */
export function stockRealDelta(kind: StockRecordKind, amount: number): number {
	switch (kind) {
		case 'purchase':
		case 'put-back':
		case 'stocktake':
			return amount;
		case 'supplier-return':
		case 'take-out':
		case 'loss':
			return -amount;
		default:
			return 0;
	}
}
