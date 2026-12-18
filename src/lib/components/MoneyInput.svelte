<script lang="ts">
	import { getLocale } from '$lib/paraglide/runtime';
	import * as m from '$lib/paraglide/messages';

	let {
		label,
		value,
		optional = false,
		error = false,
		disabled = false,
		suffix,
		/** Number of decimal places of a krona (2 = öre, 6 = micro-kr). */
		precision = 2,
		onchange
	}: {
		label: string;
		value: number | undefined;
		optional?: boolean;
		error?: boolean;
		disabled?: boolean;
		suffix?: string;
		precision?: number;
		onchange: (value: number | undefined) => void;
	} = $props();

	const scale = $derived(10 ** precision);

	type ParsedMoney =
		{ valid: true; value: number | undefined } | { valid: false; value: undefined };

	function parseKronor(input: string): ParsedMoney {
		const normalized = input.trim().replaceAll(' ', '').replaceAll('\u00a0', '');
		if (!normalized) return { valid: true, value: undefined };
		const pattern = new RegExp(`^(?:\\d+(?:[.,]\\d{0,${precision}})?|[.,]\\d{1,${precision}})$`);
		if (!pattern.test(normalized)) {
			return { valid: false, value: undefined };
		}

		const [whole = '0', decimals = ''] = normalized.replace(',', '.').split('.');
		const valueInMinorUnits =
			Number(whole || '0') * scale + Number(decimals.padEnd(precision, '0'));
		return Number.isSafeInteger(valueInMinorUnits)
			? { valid: true, value: valueInMinorUnits }
			: { valid: false, value: undefined };
	}

	function formatKronor(valueInMinorUnits: number | undefined): string {
		if (
			!Number.isSafeInteger(valueInMinorUnits) ||
			valueInMinorUnits === undefined ||
			valueInMinorUnits < 0
		)
			return '';
		const separator = getLocale() === 'sv' ? ',' : '.';
		const whole = Math.floor(valueInMinorUnits / scale);
		const fraction = String(valueInMinorUnits % scale).padStart(precision, '0');
		if (precision === 2) return `${whole}${separator}${fraction}`;
		const trimmed = fraction.replace(/0+$/, '');
		return trimmed ? `${whole}${separator}${trimmed}` : String(whole);
	}

	let focused = $state(false);
	let draft = $state('');
	const parsed = $derived(parseKronor(draft));
	const invalid = $derived(error || !parsed.valid || (!optional && parsed.value === undefined));

	$effect.pre(() => {
		if (!focused && (value === undefined || Number.isSafeInteger(value))) {
			draft = formatKronor(value);
		}
	});

	function input(element: HTMLInputElement): void {
		const next = element.value;
		const compact = next.trim().replaceAll(' ', '').replaceAll('\u00a0', '');
		if (/^\d*[.,]\d{3,}$/.test(compact)) {
			element.value = draft;
			return;
		}
		draft = next;
		const result = parseKronor(next);
		onchange(result.valid ? (result.value ?? (optional ? undefined : Number.NaN)) : Number.NaN);
	}

	function blur(): void {
		focused = false;
		const result = parseKronor(draft);
		if (result.valid && result.value !== undefined) draft = formatKronor(result.value);
		else if (result.valid && optional) draft = '';
	}
</script>

<label class="field money-field">
	<span>{label}</span>
	<div class:invalid class:per-unit={!!suffix} class="money-input">
		<input
			type="text"
			inputmode="decimal"
			autocomplete="off"
			spellcheck="false"
			placeholder={m.money_input_placeholder()}
			required={!optional}
			{disabled}
			aria-invalid={invalid}
			value={draft}
			onfocus={() => (focused = true)}
			oninput={(event) => input(event.currentTarget)}
			onblur={blur} />
		<span class="currency" aria-hidden="true">{suffix ?? m.currency_suffix()}</span>
	</div>
	{#if invalid}<small class="money-error">{m.money_input_invalid()}</small>{/if}
</label>

<style>
	.money-input {
		position: relative;
	}

	.money-input input {
		padding-right: 4rem;
		font-variant-numeric: tabular-nums;
	}

	.money-input.per-unit input {
		padding-right: 9rem;
	}

	.currency {
		position: absolute;
		top: 50%;
		right: 11px;
		padding-left: 10px;
		border-left: 1px solid #3a403c;
		color: #969d98;
		font-size: 0.82rem;
		font-weight: 700;
		line-height: 1.4;
		pointer-events: none;
		transform: translateY(-50%);
	}

	.money-input.invalid input {
		border-color: #bf6b6b;
	}

	.money-error {
		color: #e7a0a0;
	}
</style>
