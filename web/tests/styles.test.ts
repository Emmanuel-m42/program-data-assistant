// In a browser: a stylesheet that won't load costs the page its looks at worst, never the chat, and it's
// asked for twice at most. The built app from plain static files, as a site serves it: Vite's own preview
// names each page's stylesheet in the HTML, where one that fails breaks nothing.
//
//   npm run build && npx playwright install webkit chromium && npm run test:browser
//   APP_URL=https://ebot.vote/demos/program-assistant/ npm run test:browser    (another build of it)
import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { chromium, webkit, type Browser, type Frame as AppFrame } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Opens a page that's still loading as the app starts, as over a real network: something in it is slow.
 * Until it has loaded, WebKit won't ask for the same address twice, whatever came of the first time. */
const STILL_LOADING = '?still-loading';
let server: Server | undefined;
let url = process.env.APP_URL ?? '';
beforeAll(async () => {
	if (url) return;
	const build = join(import.meta.dirname, '../build');
	const index = await readFile(join(build, 'index.html'));
	server = createServer(async (request, response) => {
		const { pathname: path, search } = new URL(request.url!, 'http://app');
		if (path === '/slow.png') return void setTimeout(() => response.writeHead(404).end(), 1500);
		const file = await readFile(join(build, path)).catch(() => index);
		if (search === STILL_LOADING) return void response.writeHead(200, { 'content-type': TYPES['.html'] }).end(`${file}`.replace('</body>', '<img src="/slow.png" alt="" style="display:none"></body>'));
		response.writeHead(200, { 'content-type': file === index ? TYPES['.html'] : (TYPES[extname(path)] ?? 'application/octet-stream') }).end(file);
	});
	await new Promise<void>((up) => server!.listen(0, '127.0.0.1', up));
	url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});
afterAll(() => {
	server?.closeAllConnections();
	server?.close();
});

const PHONE = { width: 393, height: 695 };
const LAPTOP = { width: 1280, height: 800 };
/** The build's numbered files: 0 is the frame round every page, 2 the chat, 3 the offices. */
const SHARED = /assets\/0\.[^/]*\.css/;
const CHAT = /assets\/2\.[^/]*\.css/;
const OFFICES = /assets\/3\.[^/]*\.css/;
const CHAT_SCRIPT = /nodes\/2\.[^/]*\.js/;

interface How {
	size: typeof PHONE;
	framed: boolean;
	loading?: boolean;
	/** The files that fail, how many times, and how long the try after that takes. */
	files: RegExp;
	times: number;
	slow?: number;
}

describe.each([
	['WebKit', webkit],
	['Chromium', chromium]
])('%s', (_, engine) => {
	let browser: Browser;
	beforeAll(async () => {
		browser = await engine.launch();
	}, 60_000);
	afterAll(() => browser?.close());

	async function open({ size, framed, loading = false, files, times, slow = 0 }: How) {
		const link = url + (loading ? STILL_LOADING : '');
		const touch = size === PHONE;
		const context = await browser.newContext({ viewport: size, isMobile: touch, hasTouch: touch });
		const page = await context.newPage();
		const asked = new Map<string, number>();
		const errors: string[] = [];
		page.on('pageerror', (e) => errors.push(String(e)));
		page.on('console', (m) => {
			if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text());
		});
		await page.route(files, async (route) => {
			const file = new URL(route.request().url()).pathname; // the second try's address has more to it
			asked.set(file, (asked.get(file) ?? 0) + 1);
			if (asked.get(file)! <= times) return route.fulfill({ status: 503, body: 'Not now' });
			await wait(slow);
			await route.continue();
		});
		// Each frame's look at whether the chat shows, and with its styles or without.
		await page.addInitScript(() => {
			const seen: string[] = ((window as unknown as { seen: string[] }).seen = []);
			const frame = () => {
				const log = document.querySelector('.log');
				const bar = document.querySelector('.window');
				const now = !bar ? 'nothing' : `${getComputedStyle(bar).display === 'grid' ? 'framed' : 'bare'} ${!log ? 'no chat' : getComputedStyle(log).overflowY === 'auto' ? 'styled' : 'plain'}`;
				if (seen.at(-1) !== now) seen.push(now);
				requestAnimationFrame(frame);
			};
			frame();
		});
		let app: AppFrame = page.mainFrame();
		if (framed) {
			const around = new URL('/around-the-app', url).href;
			await page.route(around, (route) =>
				route.fulfill({
					contentType: 'text/html',
					body: `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0"><iframe name="app" src="${link}" style="display:block;border:0;width:100%;height:${size.height - 80}px"></iframe>`
				})
			);
			await page.goto(around, { waitUntil: 'commit' });
			app = (await (await page.waitForSelector('iframe')).contentFrame())!;
		} else await page.goto(link, { waitUntil: 'commit' });
		return {
			page,
			app,
			errors,
			/** How often each of the files was asked for. */
			asks: () => [...asked.values()],
			/** What each frame so far has shown, up to one that's drawn after this is asked. */
			seen: () => app.evaluate(() => new Promise<string[]>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done((window as unknown as { seen: string[] }).seen))))),
			async answers() {
				await app.locator('.chips .pill').first().click({ timeout: 6000 });
				await app.locator('.log > .answer').first().waitFor({ timeout: 6000 });
				return app.locator('.log > .answer').count();
			},
			close: () => context.close()
		};
	}

	const places = [
		{ where: 'phone, opened directly', size: PHONE, framed: false },
		{ where: "phone, in a site's frame, still loading", size: PHONE, framed: true, loading: true },
		{ where: 'laptop, opened directly, still loading', size: LAPTOP, framed: false, loading: true },
		{ where: "laptop, in a site's frame", size: LAPTOP, framed: true }
	];
	describe.each(places)('$where', (place) => {
		it.each([
			["the chat's", CHAT],
			['the shared', SHARED]
		])('shows the chat once, styled, when %s stylesheet fails the first time', async (_, files) => {
			const chat = await open({ ...place, files, times: 1, slow: 500 });
			await chat.app.locator('.chips .pill').first().waitFor({ timeout: 6000 });
			expect(await chat.seen()).toEqual(['nothing', 'framed styled']);
			expect(await chat.answers()).toBe(1);
			expect(chat.asks()).toEqual([2]);
			expect(chat.errors).toEqual([]);
			await chat.close();
		}, 20_000);

		it.each([
			["the chat's", CHAT, 'framed plain'],
			['the shared', SHARED, 'bare styled']
		])('answers without %s stylesheet when it fails every time, and stops asking', async (_, files, look) => {
			const chat = await open({ ...place, files, times: Infinity });
			expect(await chat.answers()).toBe(1);
			await chat.page.waitForTimeout(500);
			expect(await chat.seen()).toEqual(['nothing', look]);
			expect(chat.asks()).toEqual([2]);
			expect(chat.errors).toEqual([]);
			await chat.close();
		}, 20_000);

		it("still says so when the chat's script fails, and doesn't ask again", async () => {
			const chat = await open({ ...place, files: CHAT_SCRIPT, times: Infinity });
			await chat.app.getByText('Internal Error').waitFor({ timeout: 6000 });
			// How often a browser asks by itself, for the preload and then the import, is its own business.
			const asks = chat.asks();
			await chat.page.waitForTimeout(1000);
			expect(await chat.app.locator('.log').count()).toBe(0);
			expect(chat.asks()).toEqual(asks);
			expect(chat.errors).not.toEqual([]);
			await chat.close();
		}, 20_000);
	});

	it('asks for a stylesheet once when it loads, however slowly', async () => {
		for (const files of [CHAT, SHARED]) {
			const chat = await open({ size: PHONE, framed: false, files, times: 0, slow: 1500 });
			expect(await chat.answers()).toBe(1);
			expect(chat.asks()).toEqual([1]);
			expect(await chat.seen()).toEqual(['nothing', 'framed styled']);
			await chat.close();
		}
	}, 30_000);

	it('shows the chat plain while the second try takes too long, and styles it once when that comes', async () => {
		const chat = await open({ size: PHONE, framed: false, files: CHAT, times: 1, slow: 3500 });
		await chat.app.locator('.chips .pill').first().waitFor({ timeout: 3000 });
		expect(await chat.seen()).toEqual(['nothing', 'framed plain']);
		await chat.page.waitForTimeout(3000);
		expect(await chat.seen()).toEqual(['nothing', 'framed plain', 'framed styled']);
		expect(chat.asks()).toEqual([2]);
		await chat.close();
	}, 20_000);

	it("doesn't ask a third time on coming back to the page", async () => {
		const chat = await open({ size: LAPTOP, framed: false, files: CHAT, times: Infinity });
		await chat.app.locator('.chips .pill').first().waitFor({ timeout: 6000 });
		await chat.app.locator('aside.side a', { hasText: 'Offices' }).click();
		await chat.app.locator('[role="tab"]').first().waitFor({ timeout: 5000 });
		await chat.app.locator('aside.side a', { hasText: 'Chat' }).click();
		expect(await chat.answers()).toBe(1);
		expect(chat.asks()).toEqual([2]);
		expect(chat.errors).toEqual([]);
		await chat.close();
	}, 20_000);

	it('keeps the page on screen until the next one has its styles', async () => {
		const chat = await open({ size: LAPTOP, framed: false, files: OFFICES, times: 1, slow: 800 });
		await chat.app.locator('.chips .pill').first().waitFor();
		await chat.app.evaluate(() => {
			const seen: string[] = ((window as unknown as { pages: string[] }).pages = []);
			const frame = () => {
				const tabs = document.querySelector('[role="tablist"]');
				const now = document.querySelector('.log') ? 'chat' : !tabs ? 'neither' : getComputedStyle(tabs).display === 'flex' ? 'offices' : 'offices, plain';
				if (seen.at(-1) !== now) seen.push(now);
				requestAnimationFrame(frame);
			};
			frame();
		});
		await chat.app.locator('aside.side a', { hasText: 'Offices' }).click();
		await chat.app.locator('[role="tab"]').first().waitFor({ timeout: 5000 });
		await chat.page.waitForTimeout(1200);
		expect(await chat.app.evaluate(() => (window as unknown as { pages: string[] }).pages)).toEqual(['chat', 'offices']);
		expect(chat.asks()).toEqual([2]);
		expect(chat.errors).toEqual([]);
		await chat.close();
	}, 20_000);
});
