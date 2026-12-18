<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { auth } from '$lib/auth.svelte';
	import { syncServerClock } from '$lib/server-clock';
	import { getMe, listVoteMeetings, saveLanguage } from '$lib/api/admin';
	import { goto } from '$app/navigation';
	import { frontendError } from '$lib/api/client';
	import SearchSelect from '$lib/components/SearchSelect.svelte';
	import ToastStack from '$lib/components/ToastStack.svelte';
	import PersonalAccountSetting from '$lib/components/PersonalAccountSetting.svelte';
	import * as m from '$lib/paraglide/messages';
	import { getLocale, setLocale } from '$lib/paraglide/runtime';
	import { Button, WillowDark } from '@svar-ui/svelte-core';
	import {
		Bell,
		CalendarDays,
		ClipboardList,
		LogOut,
		Menu,
		Package,
		Receipt,
		Plus,
		Ticket,
		Users,
		Vote,
		X
	} from '@lucide/svelte';
	import './layout.css';

	let { children } = $props();
	let menuOpen = $state(false);
	let hasAdminGroup = $state<boolean | null>(null);
	let hasVoteAccess = $state(false);
	let adminAccessError = $state<string | null>(null);
	const callbackPage = $derived(page.url.pathname.startsWith('/auth/callback'));

	function supportedLocale(language: string): 'en' | 'sv' | null {
		const primaryLanguage = language.toLowerCase().split('-')[0];
		return primaryLanguage === 'en' || primaryLanguage === 'sv' ? primaryLanguage : null;
	}

	async function persistBrowserLocale(locale: 'en' | 'sv'): Promise<void> {
		await setLocale(locale, { reload: false });
		window.location.replace(window.location.href);
	}

	$effect(() => {
		void auth.initialize();
		void syncServerClock();
	});

	async function loadAdminAccess(): Promise<void> {
		adminAccessError = null;
		try {
			const me = await getMe();
			const storedLocale = supportedLocale(me.language);
			if (storedLocale && storedLocale !== getLocale()) {
				await persistBrowserLocale(storedLocale);
				return;
			}
			const isGroupAdmin = me.admin_group_ids.length > 0;
			hasVoteAccess = !isGroupAdmin && (await listVoteMeetings()).length > 0;
			hasAdminGroup = isGroupAdmin;
			if (hasVoteAccess && !page.url.pathname.startsWith('/votes')) {
				await goto(resolve('/votes'));
			}
		} catch (cause) {
			adminAccessError = frontendError(cause) ?? m.error_title();
		}
	}

	$effect(() => {
		if (auth.status === 'authenticated') void loadAdminAccess();
		else {
			hasAdminGroup = null;
			hasVoteAccess = false;
			adminAccessError = null;
		}
	});

	async function changeLocale(locale: string): Promise<void> {
		if (locale !== 'en' && locale !== 'sv') return;
		if (locale === getLocale()) return;
		try {
			if (auth.status === 'authenticated') await saveLanguage(locale);
			await persistBrowserLocale(locale);
		} catch (cause) {
			frontendError(cause);
		}
	}
</script>

<svelte:head><title>{m.app_name()}</title></svelte:head>

<svelte:window
	ononline={() => {
		if (auth.status === 'authenticated') void loadAdminAccess();
	}} />

<WillowDark>
	{#if callbackPage}
		{@render children()}
	{:else if auth.status === 'loading'}
		<main class="center-stage" aria-live="polite">
			<div class="loader"></div>
			<p>{m.auth_loading()}</p>
		</main>
	{:else if auth.status === 'anonymous'}
		<main class="login-stage">
			<section class="login-card">
				<div class="brand-mark"><img src="/favicon.svg" alt="" /></div>
				<p class="eyebrow">{m.app_name()}</p>
				<h1>{m.login_title()}</h1>
				<p class="muted">{m.login_description()}</p>
				{#if auth.error}<p class="error-banner">{auth.error}</p>{/if}
				<Button
					type="primary block"
					text={m.login_email()}
					onclick={() => void auth.login(page.url.pathname)} />
				<div class="locale-picker">
					<span>{m.language()}</span>
					<SearchSelect
						label={m.language()}
						showLabel={false}
						value={getLocale()}
						options={[
							{ id: 'sv', label: m.swedish() },
							{ id: 'en', label: m.english() }
						]}
						onchange={(locale) => void changeLocale(locale)} />
				</div>
			</section>
		</main>
	{:else if hasAdminGroup === null && !adminAccessError}
		<main class="center-stage" aria-live="polite">
			<div class="loader"></div>
			<p>{m.loading()}</p>
		</main>
	{:else if (hasAdminGroup === false && !hasVoteAccess) || adminAccessError}
		<main class="login-stage">
			<section class="login-card">
				<div class="brand-mark"><Users size={30} /></div>
				<h1>{adminAccessError ? m.error_title() : m.no_admin_access_title()}</h1>
				<p class="error-banner" role="alert">{adminAccessError ?? m.no_admin_groups()}</p>
				{#if adminAccessError}
					<Button
						type="primary block"
						text={m.try_again()}
						onclick={() => void loadAdminAccess()} />
				{/if}
				<Button type="secondary block" text={m.logout()} onclick={() => void auth.logout()} />
			</section>
		</main>
	{:else}
		<div class="app-frame">
			<header class="mobile-header">
				<a class="brand" href={resolve('/')}>
					<img src="/favicon.svg" alt="" />
					<span>{m.app_name()}</span>
				</a>
				<button class="icon-button" onclick={() => (menuOpen = !menuOpen)} aria-label="Menu">
					{#if menuOpen}<X />{:else}<Menu />{/if}
				</button>
			</header>
			<aside class:open={menuOpen} class="sidebar">
				<a class="sidebar-brand" href={resolve('/')} onclick={() => (menuOpen = false)}>
					<span class="brand-mark small"><img src="/favicon.svg" alt="" /></span>
					<span>{m.app_name()}</span>
				</a>
				<nav aria-label="Main navigation">
					{#if hasAdminGroup}
						<a
							class:active={page.url.pathname === '/'}
							href={resolve('/')}
							onclick={() => (menuOpen = false)}>
							<CalendarDays size={19} />
							{m.nav_activities()}
						</a>
						<a
							class:active={page.url.pathname.startsWith('/activities/new')}
							href={resolve('/activities/new')}
							onclick={() => (menuOpen = false)}>
							<Plus size={19} />
							{m.new_activity()}
						</a>
						<a
							class:active={page.url.pathname.startsWith('/products')}
							href={resolve('/products')}
							onclick={() => (menuOpen = false)}>
							<Ticket size={19} />
							{m.nav_products()}
						</a>
						<a
							class:active={page.url.pathname.startsWith('/questionnaires')}
							href={resolve('/questionnaires')}
							onclick={() => (menuOpen = false)}>
							<ClipboardList size={19} />
							{m.nav_questionnaires()}
						</a>
						<a
							class:active={page.url.pathname.startsWith('/stock')}
							href={resolve('/stock')}
							onclick={() => (menuOpen = false)}>
							<Package size={19} />
							{m.nav_stock()}
						</a>
						<a
							class:active={page.url.pathname.startsWith('/purchases')}
							href={resolve('/purchases')}
							onclick={() => (menuOpen = false)}>
							<Receipt size={19} />
							{m.nav_purchases()}
						</a>
						<a
							class:active={page.url.pathname.startsWith('/votes')}
							href={resolve('/votes')}
							onclick={() => (menuOpen = false)}>
							<Vote size={19} />
							{m.nav_votes()}
						</a>
						<a
							class:active={page.url.pathname.startsWith('/groups')}
							href={resolve('/groups')}
							onclick={() => (menuOpen = false)}>
							<Users size={19} />
							{m.nav_groups()}
						</a>
						<a
							class:active={page.url.pathname.startsWith('/news')}
							href={resolve('/news')}
							onclick={() => (menuOpen = false)}>
							<Bell size={19} />
							{m.news()}
						</a>
					{:else}
						<a
							class:active={page.url.pathname.startsWith('/purchases')}
							href={resolve('/purchases')}
							onclick={() => (menuOpen = false)}>
							<Receipt size={19} />
							{m.nav_purchases()}
						</a>
						<a
							class:active={page.url.pathname.startsWith('/votes')}
							href={resolve('/votes')}
							onclick={() => (menuOpen = false)}>
							<Vote size={19} />
							{m.nav_votes()}
						</a>
					{/if}
				</nav>
				<div class="sidebar-footer">
					<PersonalAccountSetting />
					<div class="locale-picker compact">
						<span>{m.language()}</span>
						<SearchSelect
							label={m.language()}
							showLabel={false}
							value={getLocale()}
							options={[
								{ id: 'sv', label: 'SV' },
								{ id: 'en', label: 'EN' }
							]}
							onchange={(locale) => void changeLocale(locale)} />
					</div>
					<button class="nav-button" onclick={() => void auth.logout()}>
						<LogOut size={18} />
						{m.logout()}
					</button>
				</div>
			</aside>
			{#if menuOpen}
				<button class="scrim" aria-label="Close menu" onclick={() => (menuOpen = false)}></button>
			{/if}
			<main class="content">{@render children()}</main>
		</div>
	{/if}
</WillowDark>
<ToastStack />
