import type { AvailableAddon } from '$lib/api/types';

type TicketAddon = AvailableAddon;

/**
 * The free-text dietary-preferences add-on. The flag lets the apps fill it from the buyer's saved
 * preferences; the backend allows one per add-on set, free text without options.
 */
export function createDietaryPreferencesAddon(): TicketAddon {
	return {
		id: crypto.randomUUID(),
		name: { sv: 'Matpreferens', en: 'Dietary preferences' },
		multiple_alternatives: false,
		has_text_field: true,
		required: false,
		is_dietary_preferences: true,
		options: []
	};
}

export function copyTicketAddon(addon: TicketAddon): TicketAddon {
	return { ...structuredClone(addon), id: crypto.randomUUID() };
}
