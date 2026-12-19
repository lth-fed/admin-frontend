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
