/** Easter eggs. Keep these small and side-effect only, so they never obscure the real behaviour. */

/** Typing one of these in the personal account field switches the theme. */
const PINK_WORD = 'linneaharrätt';
const DARK_WORD = 'linneaharfel';

/** Only the chosen theme is remembered, so clearing it returns to the app's own dark theme. */
const THEME_KEY = 'fed-admin:easter-egg-theme';

let pinkTheme: Promise<unknown> | null = null;

function rememberTheme(pink: boolean): void {
	try {
		if (pink) window.localStorage.setItem(THEME_KEY, 'pink');
		else window.localStorage.removeItem(THEME_KEY);
	} catch {
		// Storage can be unavailable (private mode); the theme still applies for this page.
	}
}

/** The pink stylesheet is only fetched the first time it is needed. */
async function applyTheme(pink: boolean): Promise<void> {
	if (pink) {
		pinkTheme ??= import('./styles/pink.css');
		await pinkTheme;
		document.documentElement.dataset.theme = 'pink';
	} else {
		delete document.documentElement.dataset.theme;
	}
	rememberTheme(pink);
}

/** Re-applies the remembered theme; called once when the sidebar (and the egg's field) mounts. */
export function restoreTheme(): void {
	try {
		if (window.localStorage.getItem(THEME_KEY) === 'pink') void applyTheme(true);
	} catch {
		// Nothing remembered.
	}
}

/**
 * Applies the theme the field's word asks for.
 * Returns true when it fired, so the caller can clear the field instead of saving an invalid id.
 */
export function checkPersonalAccountEgg(value: string): boolean {
	const word = value.trim().toLowerCase();
	if (word !== PINK_WORD && word !== DARK_WORD) return false;
	void applyTheme(word === PINK_WORD);
	return true;
}
