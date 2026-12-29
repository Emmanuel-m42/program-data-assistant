// Where the chat goes for its newest message, and how it gets there: on a small page of its own
// (tests/page.ts), frame by frame. In a browser: tests/chat-place.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closePage, dom, El, FRAME, openPage, page, pass } from '../../tests/page';
import { atRest, easeIn, fadeIn, followNewest, growFrom, newestTop, reduced, scrollBoxTo, slideFrom, slideTime, stoodIn, touring } from './chat-scroll';

const view = 400;
const peek = 46;

beforeEach(openPage);
afterEach(closePage);

const top = (el: El) => el.getBoundingClientRect().top;
/** A log showing 400 px, with a message of each of these heights in it. */
function chat(...heights: number[]) {
	const log = new El('log', 0, heights.map((h, i) => new El(`msg m${i}`, h)));
	log.view = view;
	return { log, msgs: log.children };
}
const stood = (els: El[]) => stoodIn(els.map(dom));
const slide = (was: ReturnType<typeof stood>, els: El[], box?: El) => slideFrom(was, els.map(dom), box && dom(box));

describe('newestTop', () => {
	it('brings the log to its end for an answer that fits, no further', () => {
		// 900 px of chat, showing 300 to 700; an answer 150 px tall lands under a question at 660.
		expect(newestTop({ y: 300, view, end: 900, start: 660, peek })).toBe(500);
	});

	it('stops an answer taller than the log with its question at the top, what came before peeking over it', () => {
		expect(newestTop({ y: 300, view, end: 2000, start: 660, peek })).toBe(614);
	});

	it('moves nothing when the newest message already shows, and never back up', () => {
		expect(newestTop({ y: 0, view, end: 380, start: 300, peek })).toBe(0);
		expect(newestTop({ y: 640, view, end: 2000, start: 660, peek })).toBe(640);
	});
});

describe('slideTime', () => {
	it('is slow enough to follow, longer the further it goes', () => {
		expect([20, 300, 600, 601, 1000, 1300, 4000].map(slideTime)).toEqual([350, 450, 600, 600, 725, 943, 1100]);
	});
});

describe('the visitor\'s settings', () => {
	it('are read from the page: reduced motion', () => {
		expect(reduced()).toBe(false);
		page.reduced = true;
		expect(reduced()).toBe(true);
		vi.stubGlobal('window', undefined);
		expect(reduced(), 'where there is no page').toBe(false);
	});

	it('are read from the page around the app: the tour', () => {
		expect(touring()).toBe(false);
		page.tour = 'on';
		expect(touring()).toBe(true);
		page.tour = 'off';
		expect(touring()).toBe(false);
		page.tour = 'on';
		page.foreign = true;
		expect(touring(), "a page of another site can't be read").toBe(false);
	});
});

describe('a slide', () => {
	/** A message moved up by `px`: every frame's place, to its end. */
	async function trip(px: number) {
		const { log, msgs } = chat(100, 5000);
		log.view = 10_000;
		msgs[0].h = 100 + px;
		const was = stood([msgs[1]]);
		const from = top(msgs[1]);
		msgs[0].h = 100;
		const ms = slide(was, [msgs[1]]);
		const places = [top(msgs[1])];
		await pass(ms + 4 * FRAME, () => places.push(top(msgs[1])));
		return { from, to: 200, ms, places };
	}

	it.each([20, 150, 300, 450, 600, 601, 800, 1000, 1200, 1500])('of %i px starts where it stood, only goes on, and never faster than 2 px a ms', async (px) => {
		const { from, to, ms, places } = await trip(px);
		expect(ms).toBe(slideTime(px));
		expect(places[0]).toBeCloseTo(from, 3);
		expect(places.at(-1)).toBe(to);
		const steps = places.slice(1).map((y, i) => places[i] - y);
		expect(Math.min(...steps), 'px back').toBeGreaterThanOrEqual(0);
		expect(Math.max(...steps) / FRAME, 'px a ms at its fastest').toBeLessThanOrEqual(2.05);
		// It uses the time it says it takes: not there early, to stand and wait.
		expect(places.filter((y) => y > to + 0.5).length * FRAME).toBeGreaterThan(ms * 0.7);
	});

	it('runs from the frame after its first is painted, so a slow first frame skips none of it', async () => {
		const { places, from } = await trip(300);
		expect(places.slice(0, 3)).toEqual([from, from, from]);
		expect(places[5]).toBeLessThan(from);
	});

	it('is none at all with reduced motion, or for less than a pixel', () => {
		const { log, msgs } = chat(100, 50);
		const was = stood(msgs);
		msgs[0].h = 100.6;
		expect(slide(was, msgs)).toBe(0);
		msgs[0].h = 300;
		page.reduced = true;
		expect(slide(was, msgs)).toBe(0);
		expect(log.children.flatMap((m) => m.anims)).toEqual([]);
	});

	it('goes on from where a message shows when another starts mid way', async () => {
		const { msgs } = chat(500, 50);
		let was = stood([msgs[1]]);
		msgs[0].h = 100;
		slide(was, [msgs[1]]);
		await pass(200);
		const mid = top(msgs[1]);
		expect(mid).toBeGreaterThan(210);
		expect(mid).toBeLessThan(590);
		was = stood([msgs[1]]);
		expect(was.get(dom(msgs[1]))).toBe(mid);
		msgs[0].h = 60;
		slide(was, [msgs[1]]);
		expect(top(msgs[1])).toBeCloseTo(mid, 3);
		expect(msgs[1].moving.length, 'one slide at a time').toBe(1);
		await pass(1000);
		expect(top(msgs[1])).toBe(160);
	});

	it('takes what is new along with the message before it, and what is inside only once', () => {
		const { log, msgs } = chat(300, 50);
		const inner = new El('inner', 20);
		msgs[1].put([inner]);
		const was = stood([...msgs, inner]);
		const at = top(inner);
		msgs[0].h = 100;
		const fresh = new El('msg fresh', 80);
		log.put([...msgs, fresh]);
		slide(was, [...msgs, fresh, inner]);
		expect(fresh.slid).toBeCloseTo(200, 3);
		expect(top(inner), 'inside: carried by its message').toBeCloseTo(at, 3);
		expect(inner.anims).toEqual([]);
		expect(msgs[0].anims, "one that hasn't moved").toEqual([]);
	});

	it('takes what is new inside a message along with that message', () => {
		const { msgs } = chat(300, 50);
		const was = stood(msgs);
		msgs[0].h = 100;
		const inner = new El('inner', 20);
		msgs[1].put([inner]);
		slide(was, [...msgs, inner]);
		expect(inner.slid).toBe(0);
		expect(top(inner)).toBeCloseTo(top(msgs[1]) + 50, 3);
	});

	it('leaves out what never shows in the log on the way', () => {
		const { log, msgs } = chat(300, 300, 300, 300, 300, 300);
		const was = stood(msgs);
		scrollBoxTo(dom(log), 700);
		slide(was, msgs, log);
		// The log shows 100 to 500: before, messages 0 and 1; after, 2 and 3. The last is under it all the way.
		expect(msgs.map((m) => m.anims.length)).toEqual([1, 1, 1, 1, 0, 0]);
		for (const m of msgs) m.anims = [];
		const next = stood(msgs);
		scrollBoxTo(dom(log), 1400);
		slide(next, msgs, log);
		expect(msgs.map((m) => m.anims.length), 'the first two are over it all the way').toEqual([0, 0, 1, 1, 1, 1]);
	});

	it('is as long on screen where the site shows the app smaller', async () => {
		page.scale = 0.5;
		const { msgs } = chat(500, 50);
		const was = stood([msgs[1]]);
		const from = top(msgs[1]);
		msgs[0].h = 100;
		expect(slide(was, [msgs[1]])).toBe(slideTime(200));
		expect(top(msgs[1])).toBeCloseTo(from, 3);
		await pass(1000);
		expect(top(msgs[1])).toBe(150);
	});
});

describe('where a message stands', () => {
	it("is its own place once its slide's time is up, whatever a slow phone still reads", async () => {
		page.late = 200;
		const { msgs } = chat(700, 50);
		const was = stood([msgs[1]]);
		msgs[0].h = 100;
		const ms = slide(was, [msgs[1]]);
		await pass(ms + 5 * FRAME);
		expect(msgs[1].moving.length, 'it still says it runs').toBe(1);
		expect(top(msgs[1]), 'the wrong reading this is about').toBeCloseTo(800, 3);
		expect(stood([msgs[1]]).get(dom(msgs[1]))).toBe(200);
	});

	it('is its own place too when a slide has ended', async () => {
		page.late = 100;
		const { msgs } = chat(700, 50);
		const was = stood([msgs[1]]);
		msgs[0].h = 100;
		await pass(slide(was, [msgs[1]]) + 100 + 4 * FRAME);
		expect(msgs[1].anims[0].playState).toBe('finished');
		expect(top(msgs[1]), 'the wrong reading, still').toBeCloseTo(800, 3);
		expect(stood([msgs[1]]).get(dom(msgs[1]))).toBe(200);
	});

	it('leaves a slide on its way alone', async () => {
		const { msgs } = chat(700, 50);
		const was = stood([msgs[1]]);
		msgs[0].h = 100;
		slide(was, [msgs[1]]);
		expect(stood([msgs[1]]).get(dom(msgs[1])), 'before it starts').toBeCloseTo(800, 3);
		await pass(300);
		stood([msgs[1]]);
		expect(msgs[1].moving.length).toBe(1);
	});
});

describe('followNewest', () => {
	/** A question and an answer under what's there, and the log following them. */
	function land(log: El, question: number, answer: number, options: { peek?: number; stay?: boolean; start?: null } = {}) {
		const was = stood(log.children);
		const q = new El('msg me', question);
		const a = new El('msg answer', answer);
		log.put([...log.children, q, a]);
		const ms = followNewest(dom(log), was, { start: dom(q), peek, ...options });
		return { q, a, ms };
	}

	it('goes to the end for an answer that fits, sliding from where it all stood', async () => {
		const { log, msgs } = chat(300, 100);
		const at = top(msgs[1]);
		const { ms } = land(log, 40, 100);
		expect(log.scrollTop).toBe(140);
		expect(ms).toBe(slideTime(140));
		expect(top(msgs[1])).toBeCloseTo(at, 3);
		await pass(ms + 50);
		expect(top(msgs[1])).toBe(at - 140);
	});

	it('stops at the question of a long answer, a little of what came before over it', () => {
		const { log } = chat(300, 100);
		land(log, 40, 2000);
		expect(log.scrollTop).toBe(400 - peek);
	});

	it('measures where things are laid out, not where a slide still shows them, at any size', async () => {
		page.scale = 0.5;
		const { log } = chat(300, 100);
		log.clientTop = 3;
		const first = land(log, 40, 300);
		expect(log.scrollTop).toBe(340);
		await pass(100);
		const was = stood(log.children);
		log.put([...log.children.slice(0, -1), new El('msg answer', 3000)]);
		followNewest(dom(log), was, { start: dom(first.q), peek });
		expect(log.scrollTop, 'the question at the top, less the peek').toBe(400 - peek);
	});

	it('stays put for someone reading further up, and still slides what grew over them', () => {
		const { log } = chat(300, 900);
		log.scrollTop = 200;
		const { ms } = land(log, 40, 100, { stay: true });
		expect(log.scrollTop).toBe(200);
		expect(ms).toBe(0);
	});

	it('follows the last message when no other is named, and does nothing without one', () => {
		const { log } = chat(300, 100);
		const was = stood(log.children);
		log.put([...log.children, new El('msg', 1000)]);
		followNewest(dom(log), was);
		expect(log.scrollTop).toBe(400);
		expect(followNewest(null, new Map())).toBe(0);
		expect(followNewest(dom(new El('log')), new Map())).toBe(0);
	});
});

describe('what is new', () => {
	it('rises a little as it fades in', async () => {
		const el = new El('msg', 80);
		easeIn(dom(el));
		expect([el.opacity, el.slid]).toEqual([0, 10]);
		await pass(150);
		expect(el.opacity).toBeGreaterThan(0.3);
		expect(el.opacity).toBeLessThan(1);
		expect(el.slid).toBeGreaterThan(0);
		await pass(200);
		expect([el.opacity, el.slid, el.moving.length]).toEqual([1, 0, 0]);
	});

	it('waits hidden for its turn', async () => {
		const el = new El('msg', 80);
		easeIn(dom(el), { after: 300 });
		await pass(300);
		expect(el.opacity).toBe(0);
		await pass(320);
		expect(el.opacity).toBe(1);
	});

	it('opens from the typing dots it takes the place of, its words fading in', async () => {
		const el = new El('msg', 0, [new El('p', 100), new El('p', 60)]);
		easeIn(dom(el), { from: { w: 50, h: 34 } });
		expect([el.cut, el.cutRight]).toEqual([126, 250]);
		expect(el.children.map((c) => c.opacity)).toEqual([0.2, 0.2]);
		expect(el.slid).toBe(0);
		await pass(200);
		expect(el.cut).toBeGreaterThan(0);
		expect(el.cut).toBeLessThan(80);
		await pass(200);
		expect([el.cut, el.cutRight, ...el.children.map((c) => c.opacity)]).toEqual([0, 0, 1, 1]);
	});

	it('smaller than the dots, is never cut from inside its own edge', () => {
		const el = new El('msg', 20);
		el.offsetWidth = 40;
		easeIn(dom(el), { from: { w: 50, h: 34 } });
		expect([el.cut, el.cutRight]).toEqual([0, 0]);
	});

	it('only fades on the tour: what it rings holds still', () => {
		page.tour = 'on';
		const plain = new El('msg', 80);
		easeIn(dom(plain));
		expect([plain.opacity, plain.slid, plain.anims.length]).toEqual([0, 0, 1]);
		const answer = new El('msg', 0, [new El('p', 100)]);
		easeIn(dom(answer), { from: { w: 50, h: 34 } });
		expect(answer.anims, 'no opening from the dots').toEqual([]);
		expect(answer.children[0].opacity).toBe(0.2);
	});

	it('is just there with reduced motion', () => {
		page.reduced = true;
		const el = new El('msg', 80, [new El('p', 20)]);
		easeIn(dom(el));
		easeIn(dom(el), { from: { w: 50, h: 34 } });
		fadeIn(dom(el));
		expect([...el.anims, ...el.children[0].anims]).toEqual([]);
		expect(() => (easeIn(null), fadeIn(null))).not.toThrow();
	});

	it('fades in as another page or conversation, not on the tour', async () => {
		const el = new El('log', 80);
		fadeIn(dom(el));
		expect(el.opacity).toBe(0.2);
		await pass(300);
		expect(el.opacity).toBe(1);
		page.tour = 'on';
		const toured = new El('log', 80);
		fadeIn(dom(toured));
		expect(toured.anims).toEqual([]);
	});
});

describe('a bubble that grew', () => {
	const grown = (to: number, before = 0) => {
		const { log, msgs } = chat(before, to);
		return { log, bubble: msgs[1] };
	};

	it('opens down from the height it had, for as long as what is under it slides', async () => {
		const { log, bubble } = grown(300);
		growFrom(dom(bubble), 100, dom(log), 500);
		expect(bubble.cut).toBe(200);
		await pass(250);
		expect(bubble.cut).toBeGreaterThan(0);
		expect(bubble.cut).toBeLessThan(200);
		expect(bubble.anims[0].duration).toBe(500);
		await pass(350);
		expect(bubble.cut).toBe(0);
	});

	it('with nothing under it, opens only as far as the log shows, in the time that takes', () => {
		// 1,000 px tall in a log showing 400: 600 px (and the log's margin) are out of sight.
		const { log, bubble } = grown(1000);
		growFrom(dom(bubble), 100, dom(log), 0);
		const [from, to] = bubble.anims[0].frames.map((f) => parseFloat(String(f.clipPath).split(' ')[2]));
		expect([from, to]).toEqual([900, 1000 - view - 24]);
		expect(bubble.anims[0].duration).toBe(slideTime(900 - 576));
		const small = grown(300);
		growFrom(dom(small.bubble), 100, dom(small.log), 0);
		expect(small.bubble.anims[0].frames.map((f) => String(f.clipPath).split(' ')[2])).toEqual(['200px', '-3px']);
		expect(small.bubble.anims[0].duration).toBe(slideTime(200));
	});

	it('all of it out of sight, takes the shortest time', () => {
		const { log, bubble } = grown(300, 800);
		growFrom(dom(bubble), 100, dom(log), 0);
		expect(bubble.cut).toBe(200);
		expect(bubble.anims[0].duration).toBe(350);
	});

	it('keeps pace with what slides away under it, over a long trip too', async () => {
		const { log, msgs } = chat(100, 60);
		log.view = 5000;
		const was = stood(msgs);
		msgs[0].h = 1000;
		const ms = slide(was, msgs, log);
		growFrom(dom(msgs[0]), 100, dom(log), ms);
		await pass(ms, () => {
			const edge = msgs[0].getBoundingClientRect().bottom - msgs[0].cut;
			expect(Math.abs(edge - top(msgs[1])), 'px between its edge and the next message').toBeLessThanOrEqual(3);
		});
	});

	it("doesn't open for less than a pixel, with reduced motion, or on the tour", () => {
		const { log, bubble } = grown(300);
		growFrom(dom(bubble), 299.5, dom(log), 500);
		growFrom(dom(bubble), 400, dom(log), 500);
		page.tour = 'on';
		growFrom(dom(bubble), 100, dom(log), 500);
		page.tour = undefined;
		page.reduced = true;
		growFrom(dom(bubble), 100, dom(log), 500);
		expect(bubble.anims).toEqual([]);
	});
});

describe('atRest', () => {
	async function sliding(px: number) {
		const { log, msgs } = chat(100 + px, 50);
		const was = stood([msgs[1]]);
		msgs[0].h = 100;
		const ms = slide(was, [msgs[1]]);
		let rested = -1;
		void atRest(dom(log)).then(() => (rested = performance.now()));
		return { ms, msgs, rested: () => rested };
	}

	it('is when the last slide has ended, however late it started', async () => {
		const { ms, rested } = await sliding(300);
		await pass(ms);
		expect(rested()).toBe(-1);
		await pass(4 * FRAME);
		expect(rested()).toBeGreaterThanOrEqual(ms);
	});

	it('is at once with nothing on its way, or no chat on screen', async () => {
		const { log } = chat(100, 50);
		let rested = 0;
		void atRest(dom(log)).then(() => rested++);
		void atRest(null).then(() => rested++);
		await pass(1);
		expect(rested).toBe(2);
	});

	it('is 3 s at most: a page in the background runs no slides', async () => {
		const { msgs, rested } = await sliding(300);
		msgs[1].anims[0].play = () => {};
		await pass(2900);
		expect(rested()).toBe(-1);
		await pass(200);
		expect(rested()).toBeGreaterThanOrEqual(3000);
	});

	it('is also when a slide is taken off on its way', async () => {
		const { msgs, rested } = await sliding(300);
		await pass(100);
		msgs[1].anims[0].cancel();
		await pass(FRAME);
		expect(rested()).toBeGreaterThan(0);
	});
});
