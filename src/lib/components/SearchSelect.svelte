<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import { Combobox } from 'bits-ui';

	type Option = { id: string; label: string };
	let {
		value,
		options,
		label,
		placeholder = label,
		/** Hide the visible label when the surrounding layout already names the column. */
		showLabel = true,
		onchange
	}: {
		value: string;
		options: Option[];
		label: string;
		placeholder?: string;
		showLabel?: boolean;
		onchange: (id: string) => void;
	} = $props();

	const items = $derived(options.map((option) => ({ value: option.id, label: option.label })));
	/** Keeps the input text in sync with the selected option (e.g. preloaded rows). */
	const inputValue = $derived(options.find((option) => option.id === value)?.label ?? '');
	let query = $state('');
	const filtered = $derived(
		query === ''
			? options
			: options.filter((option) => option.label.toLowerCase().includes(query.toLowerCase()))
	);
</script>

<!-- bits-ui combobox: Enter is ignored while the list is closed and selects the highlighted item
	while it is open, so callers can drive focus without fighting the widget. -->
<div class="field search-select">
	{#if showLabel}<span>{label}</span>{/if}
	<Combobox.Root
		type="single"
		{items}
		{value}
		{inputValue}
		onValueChange={onchange}
		onOpenChangeComplete={(open) => {
			if (!open) query = '';
		}}>
		<Combobox.Input
			autocomplete="off"
			aria-label={label}
			{placeholder}
			oninput={(e) => (query = e.currentTarget.value)} />
		<Combobox.Content sideOffset={4} class="options">
			{#each filtered as option (option.id)}
				<Combobox.Item value={option.id} label={option.label} class="option">
					{option.label}
				</Combobox.Item>
			{:else}
				<span class="empty">{m.empty()}</span>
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
