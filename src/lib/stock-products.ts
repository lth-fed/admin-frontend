import type { AdminProduct } from './api/types';

/** Normal (non-ticket, non-visibility) products, keyed by id. */
export function normalProductMap(products: AdminProduct[]): Map<string, AdminProduct> {
	return new Map(
		products.filter((product) => product.kind === 'normal').map((product) => [product.id, product])
	);
}

/** Whether the product's sales window currently covers now. */
export function isOnSale(product: AdminProduct | undefined): boolean {
	if (!product) return false;
	const now = Date.now();
	return (
		new Date(product.sales_start).getTime() <= now && now < new Date(product.sales_stop).getTime()
	);
}
