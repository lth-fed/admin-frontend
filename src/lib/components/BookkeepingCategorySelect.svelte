<script lang="ts">
	import SearchSelect from '$lib/components/SearchSelect.svelte';
	import * as m from '$lib/paraglide/messages';

	const STANDARD_CATEGORIES = [
		'Vin',
		'Öl',
		'Cider',
		'Annan lågalkoholhaltig dryck',
		'Sprit',
		'Drink',
		'Alkoholfritt',
		'null'
	] as const;
	const standardCategoryValues = new Set<string>(STANDARD_CATEGORIES);

	let {
		value,
		options = [],
		label = m.bookkeeping_category(),
		/** Allow typing a category that is not in the list. */
		allowCustom = false,
		onchange
	}: {
		value: string;
		options?: string[];
		label?: string;
		allowCustom?: boolean;
		onchange: (value: string) => void;
	} = $props();

	const categories = $derived([
		...STANDARD_CATEGORIES,
		...options.filter((option) => option && !standardCategoryValues.has(option)),
		// Keep an existing custom value visible/selectable even when typing new ones is disabled.
		...(value && !standardCategoryValues.has(value) && !options.includes(value) ? [value] : [])
	]);
	const categoryOptions = $derived(
		categories.map((category) => ({
			id: category,
			label: category === 'null' ? 'Annat' : category
		}))
	);
</script>

<SearchSelect
	{label}
	{value}
	options={categoryOptions}
	{allowCustom}
	placeholder={allowCustom ? `${m.custom_bookkeeping_category()}…` : label}
	{onchange} />
