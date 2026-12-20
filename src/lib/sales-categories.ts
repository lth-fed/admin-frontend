/**
 * PROOF OF CONCEPT — frontend-only mock of "sales categories".
 *
 * Categories are stored only in this browser's localStorage under
 * `fed-admin:poc-sales-categories:<groupId>` and are not sent to or read from the backend.
 * REMOVE this file and its usages (`src/routes/products/+page.svelte` and the activity editor)
 * before merging to main (replace with real product category data/endpoints).
 */
export type SalesCategory = {
	id: string;
	name: string;
	/** A product belongs to at most one category. */
	productIds: string[];
};

const keyPrefix = 'fed-admin:poc-sales-categories:';

export function loadSalesCategories(groupId: string): SalesCategory[] {
	if (!groupId) return [];
	try {
		const raw = window.localStorage.getItem(`${keyPrefix}${groupId}`);
		if (!raw) return [];
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return parsed.flatMap((entry): SalesCategory[] => {
			if (typeof entry !== 'object' || entry === null) return [];
			const category = entry as Partial<SalesCategory>;
			if (typeof category.id !== 'string') return [];
			return [
				{
					id: category.id,
					name: typeof category.name === 'string' ? category.name : '',
					productIds: Array.isArray(category.productIds)
						? category.productIds.filter((id): id is string => typeof id === 'string')
						: []
				}
			];
		});
	} catch {
		return [];
	}
}

export function saveSalesCategories(groupId: string, categories: SalesCategory[]): void {
	if (!groupId) return;
	try {
		window.localStorage.setItem(`${keyPrefix}${groupId}`, JSON.stringify(categories));
	} catch {
		// Browser storage can be unavailable; the in-memory list still works for the demo.
	}
}

/** Combines categories from several groups that share a name (case-insensitive). */
export function mergeSalesCategoriesByName(categories: SalesCategory[]): SalesCategory[] {
	const merged = new Map<string, SalesCategory>();
	for (const category of categories) {
		const key = category.name.trim().toLowerCase();
		const existing = merged.get(key);
		if (existing) {
			existing.productIds = [...new Set([...existing.productIds, ...category.productIds])];
		} else {
			merged.set(key, { ...category, productIds: [...new Set(category.productIds)] });
		}
	}
	return [...merged.values()];
}
