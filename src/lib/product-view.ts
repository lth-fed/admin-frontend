/** Remembered product editor view (full or reduced), like the remembered active group. */
const storageKey = 'fed-admin:product-view';

export type ProductView = 'full' | 'simplified';

export function storedProductView(): ProductView {
	try {
		return window.localStorage.getItem(storageKey) === 'simplified' ? 'simplified' : 'full';
	} catch {
		return 'full';
	}
}

export function rememberProductView(view: ProductView): void {
	try {
		window.localStorage.setItem(storageKey, view);
	} catch {
		// Storage can be unavailable (private mode); the in-memory choice still works.
	}
}
