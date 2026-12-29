// In a browser: a question never throws the chat, and its reader never loses their place in it. Real
// taps on the built app, and every animation frame's positions on screen.
//
//   npm run build && npx playwright install webkit && npm run test:browser
//   APP_URL=https://ebot.vote/demos/program-assistant/ npm run test:browser    (another build of it)
import { webkit, type Browser, type Locator, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

interface Item {
	id: number;
	top: number;
	bottom: number;
	me: boolean;
}
interface Frame {
	t: number;
	top: number;
	bottom: number;
	items: Item[];
}

let server: PreviewServer | undefined;
let browser: Browser;
let url = process.env.APP_URL ?? '';

beforeAll(async () => {
	if (!url) {
		server = await preview({ preview: { port: 0, host: '127.0.0.1' } });
		url = server.resolvedUrls!.local[0];
	}
	browser = await webkit.launch();
}, 60_000);
afterAll(async () => {
	await browser?.close();
	await server?.close();
});

const PHONE = { width: 393, height: 695 };
const LAPTOP = { width: 1280, height: 800 };
/** Slower than an eye loses: the slides peak at 2 px a ms (chat-scroll.ts). */
const PX_PER_MS = 3;

async function open(size: { width: number; height: number }, reducedMotion: 'reduce' | 'no-preference' = 'no-preference') {
	const touch = size === PHONE;
	const page = await (await browser.newContext({ viewport: size, isMobile: touch, hasTouch: touch, reducedMotion })).newPage();
	await page.goto(url, { waitUntil: 'networkidle' });
	await page.locator('.chips .pill').first().waitFor();
	const tap = (l: Locator) => (touch ? l.tap() : l.click());
	const typing = page.locator('.log > .typing');
	const chat = {
		page,
		tap,
		async ask(words: string) {
			const chip = page.locator('.chips .pill', { hasText: words }).first();
			await chip.scrollIntoViewIfNeeded();
			await page.waitForTimeout(200);
			await tap(chip);
			await typing.waitFor({ timeout: 3000 });
		},
		async answered() {
			await typing.waitFor({ state: 'detached', timeout: 6000 });
			await page.waitForTimeout(1200);
		},
		/** The conversation as it stands: the last question's place in the log, how much of the message
		 * before it shows, how far the log is scrolled and from its end, and how many messages. */
		place: () =>
			page.evaluate(() => {
				const log = document.querySelector('.log')!;
				const box = log.getBoundingClientRect();
				const me = Array.from(log.querySelectorAll('.msg.me')).pop();
				const before = me?.previousElementSibling?.getBoundingClientRect();
				return {
					question: me ? Math.round(me.getBoundingClientRect().top - box.top) : -1,
					before: before ? Math.round(before.bottom - box.top) : -1,
					y: Math.round(log.scrollTop),
					below: Math.round(log.scrollHeight - log.clientHeight - log.scrollTop),
					messages: log.children.length
				};
			}),
		async go(name: string) {
			if (touch) {
				await tap(page.locator('.menu-btn'));
				await page.waitForTimeout(400);
				await tap(page.locator('#menu a', { hasText: name }));
			} else await tap(page.locator('aside.side a', { hasText: name }));
			await page.waitForTimeout(500);
		},
		async program(name: string) {
			await tap(page.locator('.program-switch button', { hasText: name }));
			await page.waitForTimeout(450);
		},
		/** A slow phone: this much work in every frame. */
		busy: (ms: number) =>
			page.evaluate((ms) => {
				const work = () => {
					for (const t = performance.now(); performance.now() - t < ms; );
					requestAnimationFrame(work);
				};
				requestAnimationFrame(work);
			}, ms),
		/** How far anything in the log went back down while `fn` ran: a new message only ever takes it up. */
		async back(fn: () => Promise<void>) {
			await page.evaluate(record);
			await fn();
			const frames = await page.evaluate(() => (window as unknown as { __stop: () => Frame[] }).__stop());
			let back = 0;
			for (let i = 1; i < frames.length; i++)
				for (const x of frames[i].items) back = Math.max(back, x.top - (frames[i - 1].items.find((y) => y.id === x.id)?.top ?? x.top));
			return { back, frames: frames.length };
		},
		/** The fastest anything in the log went on screen while `fn` ran, in px a ms over one frame. */
		async fastest(fn: () => Promise<void>) {
			await page.evaluate(record);
			await fn();
			const frames = await page.evaluate(() => (window as unknown as { __stop: () => Frame[] }).__stop());
			let fastest = 0;
			for (let i = 1; i < frames.length; i++) {
				const [a, b] = [frames[i - 1], frames[i]];
				for (const x of b.items) {
					const o = a.items.find((y) => y.id === x.id);
					if (!o || ((o.bottom < a.top || o.top > a.bottom) && (x.bottom < b.top || x.top > b.bottom))) continue;
					fastest = Math.max(fastest, Math.abs(x.top - o.top) / Math.max(17, b.t - a.t));
				}
			}
			return { fastest, frames: frames.length };
		}
	};
	return chat;
}

function record() {
	const ids = new WeakMap<Element, number>();
	const frames: Frame[] = [];
	let n = 0;
	let on = true;
	(window as unknown as { __stop: () => Frame[] }).__stop = () => {
		on = false;
		return frames;
	};
	const frame = () => {
		const log = document.querySelector('.log');
		if (!on || !log) return;
		requestAnimationFrame(frame);
		const box = log.getBoundingClientRect();
		// Where it's laid out, and how far its slide still has to go by the slide's own count: a slow
		// WebKit can read the box itself wrong as a slide ends. The log isn't scaled here.
		const topOf = (e: HTMLElement) => {
			const slide = e.getAnimations().map((a) => a.effect as KeyframeEffect).find((f) => /^translateY/.test(String(f.getKeyframes()[0].transform)));
			const from = slide ? parseFloat(String(slide.getKeyframes()[0].transform).slice(11)) : 0;
			return box.top + e.offsetTop - log.scrollTop + from * (1 - (slide?.getComputedTiming().progress ?? 1));
		};
		frames.push({
			t: performance.now(),
			top: box.top,
			bottom: box.bottom,
			items: Array.from(log.children as HTMLCollectionOf<HTMLElement>, (e) => {
				if (!ids.has(e)) ids.set(e, ++n);
				const top = topOf(e);
				return { id: ids.get(e)!, top, bottom: top + e.offsetHeight, me: e.matches('.me') };
			})
		});
	};
	requestAnimationFrame(frame);
}

// Short, long, then one asked under the long one: the log's longest trip.
const ASK = ['active canvassers are regulars', 'untouched or only lightly', 'fourth office'];

describe('a new message', () => {
	it.each([
		['a phone', PHONE],
		['a laptop', LAPTOP]
	])('slides in on %s, with what he was reading still showing', async (_, size) => {
		const chat = await open(size);
		for (const words of ASK) {
			const { fastest, frames } = await chat.fastest(async () => {
				await chat.ask(words);
				await chat.answered();
			});
			expect(frames, words).toBeGreaterThan(20);
			expect(fastest, `"${words}": px a ms`).toBeLessThan(PX_PER_MS);
			const p = await chat.place();
			expect(p.before, `"${words}": the message before it still shows`).toBeGreaterThan(20);
			// As far as it must: to the log's end, or to the question near the top of a long answer.
			if (p.below > 2) expect(p.question, `"${words}": the question's place over a long answer`).toBeLessThan(80);
		}
		await chat.page.context().close();
	}, 60_000);

	it.each([90, 180])('takes nothing back on a slow phone, %i ms of work a frame', async (ms) => {
		const chat = await open(PHONE);
		await chat.busy(ms);
		for (const words of [ASK[1], 'second pass on the turf', ASK[2]]) {
			const { back, frames } = await chat.back(async () => {
				await chat.ask(words);
				await chat.answered();
			});
			expect(frames, words).toBeGreaterThan(5);
			expect(back, `"${words}": px back down`).toBeLessThan(5);
		}
		await chat.page.context().close();
	}, 90_000);

	it('ends in the same places with reduced motion, at once', async () => {
		const moving = await open(PHONE);
		const still = await open(PHONE, 'reduce');
		for (const words of ASK) {
			await moving.ask(words);
			// Every place the log is seen at: where it was, the question's, the answer's.
			await still.page.evaluate(() => {
				const log = document.querySelector('.log')!;
				const seen = ((window as unknown as { __seen: Set<number> }).__seen = new Set([log.scrollTop]));
				const frame = () => {
					seen.add(log.scrollTop);
					requestAnimationFrame(frame);
				};
				frame();
			});
			await still.ask(words);
			expect(await still.page.evaluate(() => document.querySelector('.log')!.getAnimations({ subtree: true }).filter((a) => !(a instanceof CSSAnimation)).length), 'slides').toBe(0);
			for (const chat of [moving, still]) await chat.answered();
			expect(await still.page.evaluate(() => (window as unknown as { __seen: Set<number> }).__seen.size), `"${words}": places on the way`).toBeLessThanOrEqual(3);
			expect(await still.place(), words).toEqual(await moving.place());
		}
		await moving.page.context().close();
		await still.page.context().close();
	}, 60_000);
});

describe('his place in the conversation', () => {
	it('stays where he scrolled up to while an answer is on its way', async () => {
		const chat = await open(PHONE);
		await chat.ask(ASK[1]);
		await chat.answered();
		await chat.ask(ASK[2]);
		await chat.page.waitForTimeout(100);
		const up = await chat.page.evaluate(() => {
			const log = document.querySelector('.log')!;
			log.scrollTo({ top: log.scrollTop - 300, behavior: 'instant' });
			return Math.round(log.scrollTop);
		});
		await chat.answered();
		expect((await chat.place()).y).toBe(up);
		await chat.page.context().close();
	}, 60_000);

	it('stays where he scrolls up to in the very moment an answer lands', async () => {
		const chat = await open(PHONE);
		await chat.ask(ASK[1]);
		await chat.answered();
		// The answer's timer, held to go off just after he scrolls, before the browser has said he did.
		await chat.page.evaluate(() => {
			const real = window.setTimeout;
			const due = ((window as unknown as { __due: (() => void)[] }).__due = [] as (() => void)[]);
			window.setTimeout = ((f: () => void, ms?: number) => (ms! >= 600 && ms! < 3000 ? (due.push(f), 0) : real(f, ms))) as typeof setTimeout;
		});
		await chat.ask(ASK[2]);
		await chat.page.waitForTimeout(1500);
		const { up, then, landed } = await chat.page.evaluate(async () => {
			const log = document.querySelector('.log')!;
			log.scrollTo({ top: log.scrollTop - 300, behavior: 'instant' });
			const up = log.scrollTop;
			for (const f of (window as unknown as { __due: (() => void)[] }).__due) f();
			for (let i = 0; i < 20; i++) await null;
			return { up, then: log.scrollTop, landed: !log.querySelector(':scope > .typing') };
		});
		expect(landed, 'the answer landed in that moment').toBe(true);
		expect(then).toBe(up);
		await chat.page.waitForTimeout(700);
		expect((await chat.place()).y).toBe(Math.round(up));
		await chat.page.context().close();
	}, 60_000);

	it('is kept over another page and the other program', async () => {
		const chat = await open(PHONE);
		for (const words of ASK) {
			await chat.ask(words);
			await chat.answered();
		}
		const left = await chat.place();
		await chat.go('Offices');
		await chat.go('Chat');
		expect(await chat.place(), 'after Offices').toEqual(left);
		await chat.program('Voter registration');
		expect((await chat.place()).messages).toBe(1);
		await chat.program('Door to door');
		expect(await chat.place(), 'after the other program').toEqual(left);
		await chat.page.context().close();
	}, 60_000);

	it('has the answer that was on its way when he looked elsewhere', async () => {
		const chat = await open(PHONE);
		await chat.ask(ASK[0]);
		await chat.go('Offices');
		await chat.page.waitForTimeout(900);
		await chat.go('Chat');
		expect((await chat.place()).messages, 'after Offices').toBe(3);
		await chat.ask(ASK[1]);
		await chat.program('Voter registration');
		await chat.page.waitForTimeout(1500);
		await chat.program('Door to door');
		const p = await chat.place();
		expect(p.messages, 'after the other program').toBe(5);
		expect(p.question, 'its question in view').toBeGreaterThanOrEqual(0);
		await chat.page.context().close();
	}, 60_000);
});

describe('what an answer opens', () => {
	it.each(['tools', 'sources'])('opens the %s under the finger, without a jump', async (which) => {
		const chat = await open(PHONE);
		await chat.ask('second pass on the turf');
		await chat.answered();
		const summary = chat.page.locator(`details.${which} > summary`);
		await summary.evaluate((e) => {
			const log = e.closest('.log')!;
			log.scrollTo({ top: log.scrollTop + e.getBoundingClientRect().top - log.getBoundingClientRect().top - 150, behavior: 'instant' });
		});
		await chat.page.waitForTimeout(150);
		const at = () => summary.evaluate((e) => Math.round(e.getBoundingClientRect().top));
		const before = await at();
		await chat.page.evaluate(() => {
			// How far its last line (Sources, under the tool calls) sits past the bubble's edge, each frame.
			const bubble = document.querySelector('.log > .msg.answer') as HTMLElement;
			const cut = ((window as unknown as { __cut: number[] }).__cut = [] as number[]);
			const frame = () => {
				const inset = /^inset\(\S+ \S+ (-?[\d.]+)px/.exec(getComputedStyle(bubble).clipPath);
				const last = bubble.querySelector('details.sources > summary')!.getBoundingClientRect().bottom;
				if (inset) cut.push(last - (bubble.getBoundingClientRect().bottom - Number(inset[1])));
				requestAnimationFrame(frame);
			};
			frame();
		});
		await chat.tap(summary);
		// Its bubble opens down rather than standing there whole in the next frame.
		const opening = await chat.page.evaluate(() => document.querySelector('.log > .msg.answer')!.getAnimations().length);
		await chat.page.waitForTimeout(1200);
		expect(opening).toBeGreaterThan(0);
		const cut = await chat.page.evaluate(() => (window as unknown as { __cut: number[] }).__cut);
		expect(cut.length).toBeGreaterThan(5);
		expect(Math.max(...cut), 'px of what slides away cut off by the edge').toBeLessThanOrEqual(1);
		expect(await chat.page.locator(`details.${which}[open]`).count()).toBe(1);
		expect(Math.abs((await at()) - before)).toBeLessThanOrEqual(1);
		await chat.page.context().close();
	}, 60_000);
});
