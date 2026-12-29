// In a browser: a question never throws the chat, and its reader never loses their place in it. Real
// taps on the built app, and every animation frame's positions on screen.
//
//   npm run build && npx playwright install webkit && npm run test:browser
//   APP_URL=https://ebot.vote/demos/program-assistant/ npm run test:browser    (another build of it)
import { webkit, type Browser, type Frame as AppFrame, type Locator } from 'playwright';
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
/** An eye follows this: the slides peak at 2 px a ms (chat-scroll.ts), read here a frame at a time. */
const PX_PER_MS = 2.1;

interface How {
	reducedMotion?: 'reduce' | 'no-preference';
	/** The page of the app to open, from its first. */
	path?: string;
	/** In a frame part way down another page of the same site, as ebot.vote shows it; `tour`: with its voice tour on. */
	framed?: boolean;
	tour?: boolean;
}
async function open(size: { width: number; height: number }, { reducedMotion = 'no-preference', path = '', framed = false, tour = false }: How = {}) {
	const touch = size === PHONE;
	const page = await (await browser.newContext({ viewport: size, isMobile: touch, hasTouch: touch, reducedMotion })).newPage();
	const link = new URL(path, url).href;
	let app: AppFrame = page.mainFrame();
	if (framed) {
		const around = new URL('/around-the-app', url).href;
		await page.route(around, (route) =>
			route.fulfill({
				contentType: 'text/html',
				body: `<!doctype html><html${tour ? ' data-tour="on"' : ''}><meta name="viewport" content="width=device-width"><body style="margin:0;height:3000px">
					<div style="height:350px"></div><iframe name="app" src="${link}" style="display:block;border:0;width:100%;height:${size.height}px"></iframe></body></html>`
			})
		);
		await page.goto(around, { waitUntil: 'networkidle' });
		app = page.frame('app')!;
	} else await page.goto(link, { waitUntil: 'networkidle' });
	await app.locator('.program-switch').first().waitFor();
	const tap = (l: Locator) => (touch ? l.tap() : l.click());
	const typing = app.locator('.log > .typing');
	const chat = {
		page,
		app,
		tap,
		async ask(words: string) {
			const chip = app.locator('.chips .pill', { hasText: words }).first();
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
			app.evaluate(() => {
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
				await tap(app.locator('.menu-btn'));
				await page.waitForTimeout(400);
				await tap(app.locator('#menu a', { hasText: name }));
			} else await tap(app.locator('aside.side a', { hasText: name }));
			await page.waitForTimeout(500);
		},
		async program(name: string) {
			await tap(app.locator('.program-switch button', { hasText: name }));
			await page.waitForTimeout(450);
		},
		/** What's open in the answers: each one's lists, the source a number points at, and which run shows. */
		opened: () =>
			app.evaluate(() =>
				Array.from(document.querySelectorAll('.log > .msg.answer'), (a) => ({
					lists: Array.from(a.querySelectorAll('details[open]'), (d) => d.classList[0]),
					lit: Array.from(a.querySelectorAll('.card.highlighted'), (c) => c.id),
					run: a.querySelector('.toggle [aria-pressed="true"]')?.textContent
				}))
			),
		/** The furthest `l` gets from where it stands, up or down, over the next `ms`, by its place each frame. */
		strays: (l: Locator, ms: number) =>
			l.evaluate(
				(e, ms) =>
					new Promise<number>((done) => {
						const at = () => e.getBoundingClientRect().top;
						const from = at();
						let far = 0;
						const end = performance.now() + ms;
						const frame = () => {
							far = Math.max(far, Math.abs(at() - from));
							if (performance.now() < end) requestAnimationFrame(frame);
							else done(far);
						};
						frame();
					}),
				ms
			),
		/** A slow phone: this much work in every frame. */
		busy: (ms: number) =>
			app.evaluate((ms) => {
				const work = () => {
					for (const t = performance.now(); performance.now() - t < ms; );
					requestAnimationFrame(work);
				};
				requestAnimationFrame(work);
			}, ms),
		/** How far anything in the log went back down while `fn` ran: a new message only ever takes it up. */
		async back(fn: () => Promise<void>) {
			await app.evaluate(record);
			await fn();
			const frames = await app.evaluate(() => (window as unknown as { __stop: () => Frame[] }).__stop());
			let back = 0;
			for (let i = 1; i < frames.length; i++)
				for (const x of frames[i].items) back = Math.max(back, x.top - (frames[i - 1].items.find((y) => y.id === x.id)?.top ?? x.top));
			return { back, frames: frames.length };
		},
		/** The fastest anything in the log went on screen while `fn` ran, in px a ms over one frame. */
		async fastest(fn: () => Promise<void>) {
			await app.evaluate(record);
			await fn();
			const frames = await app.evaluate(() => (window as unknown as { __stop: () => Frame[] }).__stop());
			let fastest = 0;
			for (let i = 1; i < frames.length; i++) {
				const [a, b] = [frames[i - 1], frames[i]];
				for (const x of b.items) {
					const o = a.items.find((y) => y.id === x.id);
					if (!o || ((o.bottom < a.top || o.top > a.bottom) && (x.bottom < b.top || x.top > b.bottom))) continue;
					fastest = Math.max(fastest, Math.abs(x.top - o.top) / Math.max(16, b.t - a.t));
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
			// The clock the slides themselves go by.
			t: Number(document.timeline.currentTime),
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
		const still = await open(PHONE, { reducedMotion: 'reduce' });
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

	it("shows the first baseline's answer in place of this one, the switch staying under the finger", async () => {
		const chat = await open(PHONE);
		await chat.ask(ASK[0]);
		await chat.answered();
		await chat.ask('second pass on the turf');
		await chat.answered();
		const bubble = chat.app.locator('.log > .msg.answer').last();
		const toggle = bubble.locator('.toggle');
		const words = () => bubble.locator('.answer').innerText();
		const now = await words();
		for (const [run, before] of [['Before', true], ['Current', false]] as const) {
			const strayed = chat.strays(toggle, 1200);
			await chat.tap(toggle.locator('button', { hasText: run }));
			expect(await strayed, `"${run}": px the switch moved`).toBeLessThanOrEqual(1);
			expect(await toggle.locator('[aria-pressed="true"]').innerText()).toContain(run);
			expect((await words()) === now, `"${run}": the current answer shows`).toBe(!before);
		}
		await chat.page.context().close();
	}, 60_000);

	it("brings a number's source into view in the chat alone, not in the page around the app", async () => {
		const chat = await open(PHONE, { framed: true });
		await chat.ask('second pass on the turf');
		await chat.answered();
		// The page around it at its top: the app's lower half is out of sight, where the source will be.
		await chat.page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
		await chat.app.locator('.log button.chip').first().evaluate((b: HTMLElement) => b.click());
		await chat.page.waitForTimeout(1200);
		const card = await chat.app.evaluate(() => {
			const box = document.querySelector('.log')!.getBoundingClientRect();
			const card = document.querySelector('.card.highlighted')!.getBoundingClientRect();
			return { over: box.top - card.top, under: card.bottom - box.bottom, tall: card.height > box.height, y: box.bottom };
		});
		expect(await chat.page.evaluate(() => scrollY), 'px the page around it scrolled').toBe(0);
		expect(card.over, 'its top is in the chat').toBeLessThanOrEqual(0);
		if (!card.tall) expect(card.under, 'and its end').toBeLessThanOrEqual(0);
		expect(await chat.app.evaluate(() => document.activeElement?.className), 'and it has the focus').toContain('highlighted');
		await chat.page.context().close();
	}, 60_000);

	it('is still open after another page and the other program', async () => {
		const chat = await open(PHONE);
		await chat.ask(ASK[0]);
		await chat.answered();
		await chat.tap(chat.app.locator('.toggle button', { hasText: 'Before' }));
		await chat.ask('second pass on the turf');
		await chat.answered();
		const bubble = chat.app.locator('.log > .msg.answer').last();
		await chat.tap(bubble.locator('details.tools > summary'));
		await chat.page.waitForTimeout(700);
		await chat.tap(bubble.locator('button.chip').first());
		await chat.page.waitForTimeout(1200);
		const [left, place] = [await chat.opened(), await chat.place()];
		expect(left[0].run).toContain('Before');
		expect(left[1]).toMatchObject({ lists: ['tools', 'sources'], lit: [expect.stringMatching(/^source-/)] });
		await chat.go('Offices');
		await chat.go('Chat');
		expect([await chat.opened(), await chat.place()], 'after Offices').toEqual([left, place]);
		await chat.program('Voter registration');
		expect(await chat.opened()).toEqual([]);
		await chat.program('Door to door');
		expect([await chat.opened(), await chat.place()], 'after the other program').toEqual([left, place]);
		await chat.page.context().close();
	}, 60_000);
});

describe("while ebot.vote's voice tour shows it", () => {
	/** What the app's own animations change, of anything on the page, as a question is asked, its tool calls
	 * are opened and Offices is looked at. */
	async function moves(tour: boolean) {
		const chat = await open(PHONE, { framed: true, tour });
		await chat.app.evaluate(() => {
			const seen = ((window as unknown as { __seen: Set<string> }).__seen = new Set());
			const frame = () => {
				for (const a of document.getAnimations()) {
					if (a instanceof CSSAnimation || a instanceof CSSTransition) continue;
					for (const k of Object.keys((a.effect as KeyframeEffect).getKeyframes()[0])) if (/^(opacity|transform|translate|clipPath)$/.test(k)) seen.add(k);
				}
				requestAnimationFrame(frame);
			};
			frame();
		});
		const seen = async () => {
			const keys = await chat.app.evaluate(() => {
				const seen = (window as unknown as { __seen: Set<string> }).__seen;
				const keys = Array.from(seen).sort();
				seen.clear();
				return keys;
			});
			return keys;
		};
		await chat.ask(ASK[1]);
		const { fastest } = await chat.fastest(chat.answered);
		const asked = await seen();
		const summary = chat.app.locator('details.tools > summary');
		await summary.scrollIntoViewIfNeeded();
		await chat.page.waitForTimeout(200);
		const strayed = chat.strays(summary, 900);
		await chat.tap(summary);
		const result = { asked, strayed: await strayed, opened: await seen(), fastest, page: [] as string[] };
		expect(await chat.app.locator('details.tools[open]').count()).toBe(1);
		await chat.go('Offices');
		result.page = (await seen()).filter((k) => k !== 'translate'); // the phone's menu rises in, on both
		await chat.page.context().close();
		return result;
	}

	it('slides to a new message as ever, but only fades in what is new, and opens it at once', async () => {
		const tour = await moves(true);
		expect(tour.asked).toEqual(['opacity', 'transform']);
		expect(tour.fastest, 'no jump').toBeLessThan(PX_PER_MS);
		expect(tour.strayed, 'px the tapped line moved').toBeLessThanOrEqual(1);
		expect(tour.opened.filter((k) => k !== 'opacity')).toEqual([]);
		// Without it, the same things rise and open: the check sees them.
		const alone = await moves(false);
		expect(alone.asked).toEqual(['clipPath', 'opacity', 'transform', 'translate']);
		expect(alone.opened).toContain('clipPath');
	}, 90_000);
});

describe('the two programs', () => {
	const picked = '.program-switch [aria-pressed="true"]';

	it("opens on a link's program, or on the one picked last", async () => {
		const chat = await open(PHONE, { path: '?program=registration' });
		expect(await chat.app.locator(picked).innerText()).toContain('Voter registration');
		expect(await chat.app.locator('.log > .note').innerText()).toContain('Riverbend Registers');
		await chat.page.goto(url, { waitUntil: 'networkidle' });
		expect(await chat.app.locator(picked).innerText(), "a link isn't a pick").toContain('Door to door');
		await chat.program('Voter registration');
		await chat.page.reload({ waitUntil: 'networkidle' });
		expect(await chat.app.locator(picked).innerText()).toContain('Voter registration');
		await chat.page.evaluate(() => localStorage.setItem('pda:program', 'no such program'));
		await chat.page.reload({ waitUntil: 'networkidle' });
		expect(await chat.app.locator(picked).innerText()).toContain('Door to door');
		await chat.page.context().close();
	}, 60_000);

	it('has its own numbers on Offices, on the office a link names', async () => {
		const chat = await open(LAPTOP, { path: 'offices?office=northside' });
		const tab = chat.app.locator('[role="tab"][aria-selected="true"]');
		const dash = chat.app.locator('#office-panel');
		expect(await tab.innerText()).toBe('Northside');
		expect(await dash.locator('h2').innerText()).toBe('Riverbend Votes, Northside');
		const canvass = await dash.innerText();
		expect(canvass).toMatch(/doors to date/i);
		expect(canvass).not.toMatch(/registrations? confirmed|cards per hour/i);
		await chat.program('Voter registration');
		expect(await tab.innerText(), 'the same office').toBe('Northside');
		expect(await dash.locator('h2').innerText()).toBe('Riverbend Registers, Northside');
		const registration = await dash.innerText();
		expect(registration).not.toMatch(/doors to date/i);
		expect(registration).toMatch(/cards/i);
		await chat.page.goto(new URL('offices?office=nowhere', url).href, { waitUntil: 'networkidle' });
		expect(await tab.innerText()).toBe('All offices');
		await chat.page.context().close();
	}, 60_000);

	it('has questions of its own to pick, each until it has been asked, and all of them again after Clear chat', async () => {
		const chat = await open(PHONE, { path: '?program=registration' });
		const chips = chat.app.locator('.chips .pill');
		const all = await chips.allInnerTexts();
		expect(all.length).toBe(4);
		const clear = chat.app.locator('button.clear');
		expect(await clear.isDisabled(), 'nothing to clear yet').toBe(true);
		for (const [i, q] of all.entries()) {
			await chat.ask(q);
			expect(await clear.isDisabled(), 'not with an answer on its way').toBe(true);
			await chat.answered();
			expect(await chips.allInnerTexts()).toEqual(all.slice(i + 1));
			expect(await chat.app.locator('.suggest-h b').innerText()).toBe(String(all.length - i - 1));
		}
		expect(await chat.app.locator('.suggest .done').innerText()).toContain("That's every recorded voter registration question.");
		await chat.tap(clear);
		await chat.page.waitForTimeout(600);
		expect(await chips.allInnerTexts()).toEqual(all);
		expect(await chat.place()).toMatchObject({ messages: 1, y: 0 });
		await chat.page.context().close();
	}, 60_000);

	it("says so when nothing recorded is close to a typed question, and offers its own program's nearest", async () => {
		const chat = await open(LAPTOP);
		const own = await chat.app.locator('.chips .pill').allInnerTexts();
		await chat.app.locator('#question').fill('zebra migration goal');
		await chat.tap(chat.app.locator('.ask button', { hasText: 'Send' }));
		await chat.answered();
		const note = chat.app.locator('.log > .note').last();
		expect(await note.innerText()).toContain('none of the door to door canvassing ones is close to your question');
		const nearest = await note.locator('.pill').allInnerTexts();
		expect(nearest.length).toBeGreaterThan(0);
		for (const q of nearest) expect(own).toContain(q);
		await chat.tap(note.locator('.pill').first());
		await chat.answered();
		expect(await chat.app.locator('.log > .answer').count()).toBe(1);
		expect(await chat.app.locator('.chips .pill').allInnerTexts()).not.toContain(nearest[0]);
		await chat.page.context().close();
	}, 60_000);
});
