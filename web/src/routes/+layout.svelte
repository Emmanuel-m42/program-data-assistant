<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { DEMO } from '#lib/api.ts';
	import { program, setProgram } from '#lib/program.svelte.ts';
	import { PROGRAM_KEYS, PROGRAMS } from '#lib/programs.ts';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';
	import '../app.css';

	let { children }: LayoutProps = $props();

	const links = [
		{ href: resolve('/'), label: 'Ask' },
		{ href: resolve('/offices'), label: 'Offices' },
		{ href: resolve('/tested'), label: "How it's tested" }
	];
	const here = (href: string) => page.url.pathname.replace(/\/$/, '') === href.replace(/\/$/, '');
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
	// covers both). The whole app takes the program's colour, so it's clear which one is on screen.
	const showSwitch = $derived(!here(resolve('/tested')));
	$effect(() => {
		document.documentElement.dataset.program = program.key;
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{#if home && !framed}
	<div class="home"><div class="wrap"><a href={home} target="_top">← {homeLabel}</a></div></div>
{/if}
<header class="top">
	<div class="wrap bar">
		<a class="brand" href={resolve('/')}>Program data assistant</a>
		<nav aria-label="Main">
			{#each links as l (l.href)}
				<a href={l.href} aria-current={here(l.href) ? 'page' : undefined}>{l.label}</a>
			{/each}
		</nav>
	</div>
	{#if showSwitch}
		<div class="wrap program-row">
			<span class="program-label" id="program-label">Program</span>
			<div class="program-switch" role="group" aria-labelledby="program-label">
				{#each PROGRAM_KEYS as p (p)}
					<button type="button" aria-pressed={program.key === p} onclick={() => setProgram(p)}>{PROGRAMS[p].label}</button>
				{/each}
			</div>
		</div>
	{/if}
</header>

<main class="wrap">
	{@render children()}
</main>

{#if !DEMO}
	<footer class="wrap foot">
		<p>Live mode.</p>
	</footer>
{/if}
