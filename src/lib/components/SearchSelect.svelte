<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import { Combobox } from 'bits-ui';
	import type { Snippet } from 'svelte';

	type Option = { id: string; label: string };
	let {
		value,
		options,
		label,
		placeholder = label,
		/** Hide the visible label when the surrounding layout already names the column. */
		showLabel = true,
		disabled = false,
		/** Accept text that is not one of the options as the value. */
		allowCustom = false,
		/** Focus the input on mount (which also opens the option list). */
		focusOnMount = false,
		emptyLabel = m.empty(),
		/** Renders an option's content, e.g. a name plus an id. */
		children,
		/** Tells the caller the current search text (also called with `''` when the list closes). */
		onquery,
		onchange
	}: {
		value: string;
		options: Option[];
		label: string;
		placeholder?: string;
		showLabel?: boolean;
		disabled?: boolean;
		allowCustom?: boolean;
		focusOnMount?: boolean;
		emptyLabel?: string;
		children?: Snippet<[{ option: Option }]>;
		onquery?: (query: string) => void;
		onchange: (id: string) => void;
	} = $props();

	const items = $derived(options.map((option) => ({ value: option.id, label: option.label })));
	/** Keeps the input text in sync with the selected option (e.g. preloaded rows). */
	const selectedLabel = $derived.by(() => {
		const found = options.find((option) => option.id === value);
		if (found) return found.label;
		if (allowCustom && value) return value;
		return '';
	});
	// Writable derived: follows the selected option, but the user's typing overrides it until the
	// selection/options change again.
	let inputValue = $derived(selectedLabel);
	let open = $state(false);
	let query = $state('');
	let inputElement = $state<HTMLElement | null>(null);
	/** A click/Enter on an option wins over committing the typed filter text on close. */
	let selectedFromList = false;
	const filtered = $derived.by(() => {
		const matches =
			query === ''
				? options
				: options.filter((option) => option.label.toLowerCase().includes(query.toLowerCase()));
		if (!allowCustom) return matches;
		const typed = query.trim();
		const custom = typed || (value && !options.some((option) => option.id === value) ? value : '');
		if (!custom) return matches;
		if (options.some((option) => option.label.toLowerCase() === custom.toLowerCase()))
			return matches;
		return [...matches, { id: custom, label: custom }];
	});
	$effect(() => {
		if (focusOnMount) inputElement?.focus();
	});
</script>

<!-- bits-ui combobox: Enter is ignored while the list is closed and selects the highlighted item
	while it is open, so callers can drive focus without fighting the widget. -->
<div class="field search-select">
	{#if showLabel}<span>{label}</span>{/if}
	<Combobox.Root
		type="single"
		{items}
		{value}
		{disabled}
		allowDeselect={false}
		bind:open
		{inputValue}
		onValueChange={(id) => {
			selectedFromList = true;
			onchange(id);
		}}
		onOpenChangeComplete={(nextOpen) => {
			if (nextOpen) return;
			const typed = query;
			query = '';
			onquery?.('');
			if (allowCustom && typed.trim() && !selectedFromList) {
				const trimmed = typed.trim();
				const match = options.find(
					(option) => option.label.toLowerCase() === trimmed.toLowerCase()
				);
				if (match) {
					onchange(match.id);
					inputValue = match.label;
				} else {
					onchange(trimmed);
					inputValue = trimmed;
				}
			} else {
				inputValue = selectedLabel;
			}
			selectedFromList = false;
		}}>
		<Combobox.Input
			bind:ref={inputElement}
			autocomplete="off"
			aria-label={label}
			{placeholder}
			{disabled}
			onfocus={() => (open = true)}
			onclick={() => (open = true)}
			oninput={(e) => {
				const next = e.currentTarget.value;
				inputValue = next;
				query = next;
				selectedFromList = false;
				onquery?.(next);
			}} />
		<Combobox.Content sideOffset={4} class="options">
			{#each filtered as option (option.id)}
				<Combobox.Item value={option.id} label={option.label} class="option">
					{#if children}{@render children({ option })}{:else}{option.label}{/if}
				</Combobox.Item>
			{:else}
				<span class="empty">{emptyLabel}</span>
			{/each}
		</Combobox.Content>
	</Combobox.Root>
</div>

<style>
	.search-select :global(input) {
		width: 100%;
		border: 1px solid #3a403c;
		border-radius: 4px;
		padding: 4.3px 8px;
		color: #e4e7e5;
		background: #141715;
		font-weight: 450;
	}
	.search-select :global(input:disabled) {
		opacity: 0.6;
	}
	.search-select :global(.options) {
		z-index: 50;
		width: var(--bits-combobox-anchor-width);
		max-height: 15rem;
		overflow-y: auto;
		padding: 4px;
		border: 1px solid #3a403c;
		border-radius: 6px;
		background: #1a1d1b;
		box-shadow: 0 7px 25px rgb(0 0 0 / 0.3);
	}
	.search-select :global(.option) {
		padding: 5px 8px;
		border-radius: 4px;
		color: #e4e7e5;
		font-weight: 450;
		cursor: pointer;
	}
	.search-select :global(.option[data-highlighted]) {
		background: #292e2b;
	}
	.search-select :global(.empty) {
		display: block;
		padding: 5px 8px;
		color: #969d98;
		font-weight: 450;
	}
</style>
