<script lang="ts">
	import { untrack } from 'svelte';
	import { onNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { DEMO } from '#lib/api.ts';
	import { easeIn, fadeIn } from '#lib/chat-scroll.ts';
	import { program, setProgram } from '#lib/program.svelte.ts';
	import { PROGRAM_KEYS, PROGRAMS } from '#lib/programs.ts';
	import { stylesComing } from '#lib/styles.ts';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';
	import '../app.css';

	let { children }: LayoutProps = $props();

	// The frame of the dashboards on ebot.vote: the sections in a dark teal sidebar (behind a Menu
	// button on phones), the page's title in a teal bar, and the program switch on the right of it.
	const links = [
		{ href: resolve('/'), label: 'Chat', title: 'Program data assistant' },
		{ href: resolve('/offices'), label: 'Offices', title: 'Offices' },
		{ href: resolve('/tested'), label: "How it's tested", title: "How it's tested" }
	];
	const here = (href: string) => page.url.pathname.replace(/\/$/, '') === href.replace(/\/$/, '');
	const current = $derived(links.find((l) => here(l.href)) ?? links[0]);
	// A link back to the site hosting the demo, leaving the app (target _top). Not when the site already
	// shows the app in a frame of its own: the site is right there around it.
	const home = typeof __HOME_URL__ === 'string' ? __HOME_URL__ : '';
	const framed = typeof window !== 'undefined' && window.top !== window.self;
	const homeLabel = home ? new URL(home).hostname : '';
	// In a frame, moving between pages replaces the history entry instead of adding one: the frame
	// shares the hosting page's history, and its Back (a phone's back button, or the site's close
	// button that goes back) must leave the demo, not step back through the app's pages.
	if (framed) document.body.setAttribute('data-sveltekit-replacestate', '');

	// The program switch, on the pages that show one program at a time (not the eval page, which
	// covers both). The chat's colour follows the program, so it's clear which one is on screen.
	const showSwitch = $derived(!here(resolve('/tested')));
	$effect(() => {
		document.documentElement.dataset.program = program.key;
	});

	let menuOpen = $state(false);
	let menu: HTMLElement | undefined = $state();
	let body: HTMLElement | undefined = $state();
	let opened = '';
	$effect(() => {
		const path = page.url.pathname;
		menuOpen = false;
		// Another page fades in where the last one was, rather than snapping in.
		if (opened && opened !== path) fadeIn(untrack(() => body));
		opened = path;
	});
	$effect(() => {
		if (menuOpen) easeIn(menu);
	});
	// A stylesheet being asked for again: the first page isn't drawn until that's over, and the page on
	// screen stays until the next one has its styles, so neither is seen moving into place.
	onNavigate(() => stylesComing()?.then(() => {}));
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{#await stylesComing() then}
	<div class="window">
		<aside class="side">
			<div class="brand">
				Program data assistant
				<b>{showSwitch ? PROGRAMS[program.key].name : 'Both programs'}</b>
			</div>
			<nav aria-label="Sections">
				<ul>
					{#each links as l (l.href)}
						<li><a href={l.href} aria-current={here(l.href) ? 'page' : undefined}>{l.label}</a></li>
					{/each}
				</ul>
			</nav>
			<div class="health">
				<span class="health-label">Refresh health</span>
				<span><i aria-hidden="true"></i> {DEMO ? 'Recorded runs' : 'Live'}</span>
				{#if home && !framed}<a class="home" href={home} target="_top">← {homeLabel}</a>{/if}
			</div>
		</aside>

		<div class="main">
			<header class="head" class:with-switch={showSwitch}>
				<button type="button" class="menu-btn" aria-expanded={menuOpen} aria-controls="menu" onclick={() => (menuOpen = !menuOpen)}>
					<span aria-hidden="true"><i></i><i></i><i></i></span>Menu
				</button>
				<h1>{current.title}</h1>
				{#if showSwitch}
					<div class="program-switch" role="group" aria-label="Program">
						{#each PROGRAM_KEYS as p (p)}
							<button type="button" aria-pressed={program.key === p} onclick={() => setProgram(p)}>{PROGRAMS[p].label}</button>
						{/each}
					</div>
				{/if}
			</header>
			{#if menuOpen}
				<nav class="menu" id="menu" aria-label="Sections" bind:this={menu}>
					<ul>
						{#each links as l (l.href)}
							<li><a href={l.href} aria-current={here(l.href) ? 'page' : undefined}>{l.label}</a></li>
						{/each}
						{#if home && !framed}<li><a href={home} target="_top">← {homeLabel}</a></li>{/if}
					</ul>
				</nav>
			{/if}
			<main class="body" bind:this={body}>
				{@render children()}
			</main>
		</div>
	</div>
{/await}

<style>
	/* The whole screen, like a dashboard in its window: the page scrolls inside the body, so the
	   sidebar and title bar stay put. */
	.window {
		display: grid;
		grid-template-columns: 176px minmax(0, 1fr);
		height: 100vh;
		height: 100dvh;
		font-family: var(--display);
	}
	.side {
		display: flex;
		flex-direction: column;
		padding: 14px 10px 12px;
		background: var(--side);
		color: #fff;
		box-shadow: 7px 0 20px rgba(6, 36, 37, 0.12);
		z-index: 1;
	}
	.brand {
		padding: 2px 8px 12px;
		border-bottom: 1px solid rgba(255, 255, 255, 0.16);
		color: #9fc4c1;
		font-size: 12px;
		font-weight: 700;
		letter-spacing: 0.12em;
		line-height: 1.25;
		text-transform: uppercase;
	}
	.brand b {
		display: block;
		margin-top: 0.25rem;
		font-size: 17px;
		letter-spacing: 0;
		text-transform: none;
		color: #fff;
	}
	.side ul,
	.menu ul {
		display: grid;
		gap: 2px;
		margin: 10px 0;
		padding: 0;
		list-style: none;
	}
	.side a,
	.menu a {
		display: block;
		padding: 0.45rem 0.6rem;
		border-left: 3px solid transparent;
		color: #cfe3e1;
		font-size: 15px;
		font-weight: 700;
		text-decoration: none;
	}
	.side a[aria-current='page'],
	.menu a[aria-current='page'] {
		border-left-color: #7fd1cc;
		background: rgba(44, 138, 135, 0.28);
		color: #fff;
	}
	.side a:not([aria-current='page']):hover,
	.menu a:not([aria-current='page']):hover {
		background: rgba(255, 255, 255, 0.06);
		color: #fff;
	}
	.side a:focus-visible,
	.menu a:focus-visible {
		outline: 2px solid #fff;
		outline-offset: -2px;
	}
	.health {
		display: grid;
		gap: 4px;
		margin-top: auto;
		padding: 0.7rem 0.4rem 0;
		border-top: 1px solid rgba(255, 255, 255, 0.16);
		color: #cfe3e1;
		font-size: 12px;
	}
	.health-label {
		font-size: 10.5px;
		font-weight: 700;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: #8fb3b0;
	}
	.health i {
		display: inline-block;
		width: 7px;
		height: 7px;
		margin-right: 4px;
		border-radius: 50%;
		background: #3ddc97;
	}
	.side .home {
		margin-top: 0.4rem;
		padding: 0.5rem 0;
		border: 0;
		color: #7fd1cc;
		font-size: 13px;
	}

	/* The title bar, then the page. A phone's menu lies over the top of the page, as on the site's other
	   dashboards, so opening it doesn't push the conversation down. */
	.main {
		display: grid;
		grid-template: auto minmax(0, 1fr) / minmax(0, 1fr);
		min-width: 0;
		min-height: 0;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: stretch;
		min-height: 52px;
		background: var(--teal);
		color: #fff;
	}
	.head h1 {
		flex: 1 1 auto;
		align-self: center;
		margin: 0;
		padding: 0.55rem 0.9rem;
		font-size: 24px;
		line-height: 1;
		color: #fff;
	}
	/* The program switch: two choices in the title bar, the picked one white. */
	.program-switch {
		display: flex;
		align-items: stretch;
		background: rgba(0, 0, 0, 0.14);
	}
	.program-switch button {
		padding: 0 1.1rem;
		border: 0;
		border-left: 1px solid rgba(0, 0, 0, 0.18);
		background: transparent;
		color: #e3f1f0;
		font-family: var(--display);
		font-size: 16px;
		font-weight: 700;
		white-space: nowrap;
		cursor: pointer;
	}
	.program-switch button[aria-pressed='true'] {
		background: #fff;
		color: var(--accent-dark);
		box-shadow: inset 0 -4px 0 var(--accent);
	}
	.program-switch button:not([aria-pressed='true']):hover {
		background: rgba(255, 255, 255, 0.12);
	}
	.program-switch button:focus-visible {
		outline: 2px solid #fff;
		outline-offset: -4px;
	}
	.menu-btn,
	.menu {
		display: none;
	}
	.body {
		grid-area: 2 / 1;
		min-width: 0;
		min-height: 0;
		overflow-y: auto;
	}

	/* Phones and narrow windows: no sidebar; its sections behind a Menu button, and the program
	   switch on a row of its own under the title, half each. */
	@media (max-width: 720px) {
		.window {
			grid-template-columns: minmax(0, 1fr);
		}
		.side {
			display: none;
		}
		.menu-btn {
			display: inline-flex;
			align-items: center;
			align-self: center;
			gap: 7px;
			min-height: 34px;
			margin-left: 0.7rem;
			padding: 0.35rem 0.65rem;
			border: 1px solid rgba(255, 255, 255, 0.6);
			background: transparent;
			color: #fff;
			font-family: var(--display);
			font-size: 14px;
			font-weight: 700;
			cursor: pointer;
		}
		.menu-btn span {
			display: grid;
			gap: 2px;
			width: 12px;
		}
		.menu-btn i {
			display: block;
			height: 2px;
			background: currentColor;
		}
		.head h1 {
			font-size: 20px;
		}
		.head.with-switch .program-switch {
			flex: 1 1 100%;
			min-height: 44px;
			border-top: 1px solid rgba(255, 255, 255, 0.3);
		}
		.program-switch button {
			flex: 1 1 0;
			padding: 0.3rem 0.5rem;
			white-space: normal;
			line-height: 1.1;
		}
		.program-switch button:first-child {
			border-left: 0;
		}
		.menu {
			display: block;
			grid-area: 2 / 1;
			align-self: start;
			position: relative;
			z-index: 2;
			padding: 0 6px;
			background: var(--teal-dark);
			box-shadow: 0 8px 18px rgba(6, 36, 37, 0.22);
		}
		.menu ul {
			margin: 6px 0;
		}
	}
</style>
