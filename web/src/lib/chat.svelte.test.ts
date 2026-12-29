// The conversations and their places on screen, drawn on a small page of its own (tests/page.ts): a note,
// then each question with its typing dots or its answer, in a log 500 px tall with the suggested
// questions' row under it. In a browser: tests/chat-place.test.ts.
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closePage, dom, El, FRAME, openPage, page, pass } from '../../tests/page';
import { recorded } from './api';
import { changeIn, chat, clear, hide, readPlace, show, submit, type Exchange } from './chat.svelte';
import { slideTime } from './chat-scroll';
import { programOf, type ProgramKey } from './programs';

const VIEW = 500;
const PEEK = 46;
const pools = {
	canvass: recorded.questions.filter((q) => programOf(q) === 'canvass'),
	registration: recorded.questions.filter((q) => programOf(q) === 'registration')
};
const question = (id: string) => recorded.questions.find((q) => q.id === id)!.question;
const tall = (words: string) => Math.ceil(words.length / 32) * 20;

let log: El;
let row: El;
let key: ProgramKey;
let boxes: Map<string, El>;
let taller = 0;
const box = (id: string, make: () => El) => boxes.get(id) ?? boxes.set(id, make()).get(id)!;
const answerOf = (e: Exchange) => `${e.id}-answer`;
/** What the chat page draws, with an answer's tool calls and sources in it. */
function draw() {
	log.put([
		box(`note-${key}`, () => new El('msg bot note', 120)),
		...chat.threads[key].flatMap((e) => {
			const me = box(`${e.id}-me`, () => new El('msg me', 40));
			if (e.status === 'loading')
				return [
					me,
					box(`${e.id}-typing`, () => {
						const dots = new El('msg bot typing', 34);
						dots.offsetWidth = 50;
						return dots;
					})
				];
			const words = e.answered?.response.answer ?? 'Nothing recorded is close to that question.';
			const bubble = box(answerOf(e), () => new El('msg bot answer', tall(words), [new El('tools', 28), new El('sources', 28)]));
			bubble.children[0].h = e.now.tools ? 228 : 28;
			bubble.children[1].h = e.now.sources ? 428 : 28;
			return [me, bubble];
		})
	]);
	row.h = chat.threads[key].length ? 90 : 60;
	log.view = VIEW + 90 - row.h + taller;
}
let off = () => {};
/** The chat page with `program`'s conversation on it. */
function open(program: ProgramKey) {
	off();
	key = program;
	log = new El('log');
	row = new El('suggest', 90);
	boxes = new Map();
	new El('chat', 0, [log, row]);
	off = $effect.root(() => {
		$effect.pre(draw);
	});
	flushSync();
	show(dom(log), key, false);
}
/** Leaves for another page of the app. */
function leave() {
	off();
	hide();
}
/** The program switch: the same log, the other conversation. */
function switchTo(program: ProgramKey) {
	readPlace();
	off();
	key = program;
	off = $effect.root(() => {
		$effect.pre(draw);
	});
	flushSync();
	show(dom(log), key, true);
}
const top = (el: El) => el.getBoundingClientRect().top;
/** Where `el` is in the log, from its top. */
const at = (el: El) => top(el) - top(log);
const last = (name: string) => log.querySelectorAll(`:scope > .${name}`).at(-1)!;
const thread = () => chat.threads[key];
async function ask(id: string, wait = 4000) {
	const done = submit(question(id), key, pools[key], id);
	await pass(wait);
	return done;
}
/** Every message's place as `fn` runs, frame by frame: how far any went back down, and the fastest. */
async function watch(ms: number) {
	let was = new Map(log.children.map((c) => [c, top(c)]));
	let back = 0;
	let fastest = 0;
	await pass(ms, () => {
		const now = new Map(log.children.map((c) => [c, top(c)]));
		for (const [c, y] of now) {
			const step = was.has(c) ? was.get(c)! - y : 0;
			back = Math.max(back, -step);
			// Only what shows: before or after this frame, in the log.
			if (y < top(log) + VIEW + 30 || y + step < top(log) + VIEW + 30) fastest = Math.max(fastest, Math.abs(step) / FRAME);
		}
		was = now;
	});
	return { back, fastest };
}

beforeEach(() => {
	openPage();
	taller = 0;
	open('canvass');
});
afterEach(async () => {
	page.reduced = false;
	await pass(5000);
	clear('canvass');
	clear('registration');
	leave();
	closePage();
});

describe('a question', () => {
	it('shows at once with typing dots, and its answer after a moment', async () => {
		chat.draft = 'half typed';
		void submit(`  ${question('q04')} `, 'canvass', pools.canvass, 'q04');
		expect(thread()).toMatchObject([
			{ question: question('q04'), status: 'loading', showBefore: false, now: { tools: false, sources: false, lit: null }, before: { tools: false, sources: false, lit: null } }
		]);
		expect([chat.busy, chat.draft]).toEqual([true, '']);
		expect(log.children.map((c) => c.name)).toEqual(['msg bot note', 'msg me', 'msg bot typing']);
		await pass(640);
		expect(chat.busy).toBe(true);
		await pass(60);
		expect(chat.busy).toBe(false);
		expect(thread()[0]).toMatchObject({ status: 'done', qid: 'q04' });
		expect(thread()[0].answered?.response.answer).toBe(recorded.questions.find((q) => q.id === 'q04')!.answer);
		expect(chat.threads.registration).toEqual([]);
	});

	it('is only asked with three letters or more, one at a time', async () => {
		await submit('  hi  ', 'canvass', pools.canvass);
		expect(thread()).toEqual([]);
		const first = submit('pay', 'canvass', pools.canvass);
		await submit(question('q02'), 'canvass', pools.canvass);
		expect(thread().map((e) => e.question)).toEqual(['pay']);
		await pass(4000);
		await first;
		await ask('q02');
		expect(thread().length).toBe(2);
		expect(new Set(thread().map((e) => e.id)).size, 'each its own id').toBe(2);
		expect(thread()[0].id).toMatch(/^ex\d+$/);
	});

	it('typed in his own words, is known by the recorded question that answered it', async () => {
		void submit('active canvassers regulars', 'canvass', pools.canvass);
		await pass(4000);
		expect(thread()[0]).toMatchObject({ status: 'done', qid: 'q04' });
	});

	it("with no recorded answer, gets the nearest of this program's questions", async () => {
		void submit('quantum chromodynamics lectures', 'canvass', pools.canvass);
		await pass(4000);
		expect(thread()[0].status).toBe('nomatch');
		expect(thread()[0].nearest!.every((q) => pools.canvass.includes(q))).toBe(true);
		expect(chat.busy).toBe(false);
	});

	it('that fails says why, after the same moment', async () => {
		const broken = (what: unknown) =>
			new Proxy([], {
				get() {
					throw what;
				}
			});
		void submit('what is our pace', 'canvass', broken(new Error('The server is away')));
		await pass(600);
		expect(thread()[0].status).toBe('loading');
		await pass(3000);
		expect(thread()[0]).toMatchObject({ status: 'error', error: 'The server is away' });
		void submit('what is our pace', 'canvass', broken('offline'));
		await pass(3000);
		expect(thread()[1]).toMatchObject({ status: 'error', error: 'offline' });
		expect(chat.busy).toBe(false);
	});
});

describe('the chat, as a message lands', () => {
	it('moves nothing while it all fits', async () => {
		await ask('q04');
		expect(log.scrollTop).toBe(0);
		expect(log.children[0].anims).toEqual([]);
	});

	it('goes to its end for a question, and its answer waits until the question has come to rest', async () => {
		await ask('q08');
		const y = log.scrollTop;
		const end = log.scrollHeight - VIEW;
		expect(end, 'a long answer: the log stopped at its question').toBeGreaterThan(y);
		const from = at(last('answer'));
		void submit(question('q04'), key, pools[key], 'q04');
		expect(log.scrollTop, 'all the way to the end').toBe(log.scrollHeight - VIEW);
		const trip = log.scrollTop - y;
		expect(at(last('answer')), 'still where it stood').toBeCloseTo(from, 3);
		const ms = slideTime(trip);
		expect(ms).toBeGreaterThan(650);
		const { back, fastest } = await watch(ms + 190);
		expect(back).toBeLessThan(0.01);
		expect(fastest).toBeLessThanOrEqual(2.05);
		expect(thread()[1].status, 'until a rest after the slide').toBe('loading');
		await pass(60);
		expect(thread()[1].status).toBe('done');
	});

	it('waits for the slide itself, however late a slow phone ends it, and takes nothing back', async () => {
		await ask('q08');
		const y = log.scrollTop;
		page.late = 900;
		void submit(question('q08'), key, pools[key], 'q08');
		await pass(slideTime(log.scrollTop - y) + 400);
		expect(thread()[1].status).toBe('loading');
		// Where the question rests; the answer's own slide sets out from there, not from where the last one did.
		const rest = last('me').offsetTop - log.scrollTop;
		let landing = -1;
		await pass(800, () => {
			if (landing < 0 && thread()[1].status === 'done') landing = at(last('me'));
		});
		expect(landing).toBeCloseTo(rest, 3);
	});

	it('stops with the question of a long answer near the top, a little of the message before over it', async () => {
		await ask('q04');
		await ask('q08');
		expect(at(last('me'))).toBe(PEEK);
		expect(log.scrollHeight - VIEW - log.scrollTop).toBeGreaterThan(8);
	});

	it('opens the answer from the dots it takes the place of', async () => {
		void submit(question('q04'), key, pools[key], 'q04');
		const me = last('me');
		expect(me.opacity, 'the question fades in').toBe(0);
		expect(me.slid, 'and rises').toBe(10);
		expect(last('typing').anims, 'the dots are just there').toEqual([]);
		let landing = 0;
		await pass(720, () => {
			if (!landing && thread()[0].status === 'done') landing = last('answer').cut;
		});
		expect(landing, 'all but the height the dots had').toBe(last('answer').offsetHeight - 34);
		expect(last('answer').anims[0].frames[0].clipPath).toBe(`inset(0 250px ${landing}px 0 round 16px)`);
	});

	it('moves the row under it in step when the row changes height', async () => {
		const y = top(row);
		void submit(question('q04'), key, pools[key], 'q04');
		expect(row.h).toBe(90);
		expect(top(row), 'still where it stood').toBeCloseTo(y, 3);
		await pass(1000);
		expect(top(row)).toBe(y - 30);
	});

	it('is in the same places with reduced motion, at once', async () => {
		page.reduced = true;
		void submit(question('q08'), key, pools[key], 'q08');
		await pass(700);
		expect(thread()[0].status).toBe('done');
		void submit(question('q04'), key, pools[key], 'q04');
		expect(log.scrollTop).toBe(log.scrollHeight - VIEW);
		await pass(700);
		expect(thread()[1].status, 'nothing to wait for').toBe('done');
		expect([...log.children, row].flatMap((c) => c.anims)).toEqual([]);
	});
});

describe('someone reading further up', () => {
	/** Two answers in, a third on its way. */
	async function waiting() {
		await ask('q08');
		await ask('q04');
		void submit(question('q02'), key, pools[key], 'q02');
	}

	it('is left there when the answer lands, and brought along by their next question', async () => {
		await waiting();
		await pass(100);
		log.scrollTop -= 300;
		readPlace();
		const y = log.scrollTop;
		await pass(4000);
		expect(thread()[2].status).toBe('done');
		expect(log.scrollTop).toBe(y);
		await ask('q04');
		expect(log.scrollTop).toBeGreaterThan(y + 300);
		expect(at(last('me'))).toBeGreaterThanOrEqual(0);
		expect(at(last('me'))).toBeLessThan(VIEW);
	});

	it('is left there even if they scroll in the moment it lands, before the browser says so', async () => {
		await waiting();
		await pass(500);
		log.scrollTop -= 300;
		const y = log.scrollTop;
		await pass(4000);
		expect(thread()[2].status).toBe('done');
		expect(log.scrollTop).toBe(y);
	});

	it("isn't further up for a few pixels, or near the end", async () => {
		await waiting();
		await pass(500);
		log.scrollTop -= 8;
		const y = log.scrollTop;
		await pass(4000);
		expect(log.scrollTop).toBeGreaterThan(y);
		void submit(question('q02'), key, pools[key], 'q02');
		await pass(500);
		log.scrollTop -= 9;
		const up = log.scrollTop;
		await pass(4000);
		expect(log.scrollTop, 'nine is reading').toBe(up);
	});

	it("isn't further up when the window has only grown", async () => {
		await waiting();
		await pass(500);
		const y = log.scrollTop;
		taller = 60;
		log.view = log.view! + 60;
		readPlace();
		expect(log.scrollTop, 'the end is that much sooner').toBe(y - 60);
		await pass(4000);
		expect(thread()[2].status).toBe('done');
		expect(at(last('me')), 'brought along to the answer').toBeLessThan(VIEW / 2);
		expect(log.scrollTop).toBeGreaterThan(y - 60);
	});

	it('at the end again, is brought along', async () => {
		await waiting();
		log.scrollTop -= 300;
		readPlace();
		await pass(300);
		log.scrollTop = 1e6;
		readPlace();
		const y = log.scrollTop;
		await pass(4000);
		expect(log.scrollTop).toBeGreaterThan(y);
	});
});

describe('another page, and back', () => {
	it('keeps the conversation and the place in it', async () => {
		await ask('q08');
		await ask('q04');
		log.scrollTop -= 200;
		readPlace();
		const y = log.scrollTop;
		thread()[0].now.tools = true;
		leave();
		open('canvass');
		expect(thread().map((e) => e.qid)).toEqual(['q08', 'q04']);
		expect(thread()[0].now.tools).toBe(true);
		expect(log.scrollTop).toBe(y);
		expect(log.anims, 'the page fades in, not the chat').toEqual([]);
	});

	it('has the answer that landed meanwhile, with its question near the top', async () => {
		await ask('q04');
		void submit(question('q08'), key, pools[key], 'q08');
		await pass(100);
		leave();
		await pass(4000);
		expect(thread()[1].status).toBe('done');
		open('canvass');
		expect(at(last('me'))).toBe(PEEK);
		expect(last('me').anims, 'at once').toEqual([]);
	});

	it('leaves someone who was reading further up there, whatever landed meanwhile', async () => {
		await ask('q08');
		await ask('q04');
		void submit(question('q02'), key, pools[key], 'q02');
		await pass(100);
		log.scrollTop -= 300;
		readPlace();
		const y = log.scrollTop;
		leave();
		await pass(4000);
		open('canvass');
		expect(thread()[2].status).toBe('done');
		expect(log.scrollTop).toBe(y);
	});

	it("reads no place once the chat isn't on screen", async () => {
		await ask('q08');
		const y = log.scrollTop;
		leave();
		log.scrollTop = 0;
		readPlace();
		open('canvass');
		expect(log.scrollTop).toBe(y);
	});
});

describe('the other program', () => {
	it('has a conversation and a place of its own, and fades in', async () => {
		await ask('q08');
		await ask('q04');
		const y = log.scrollTop;
		switchTo('registration');
		expect(log.children.length).toBe(1);
		expect(log.opacity).toBe(0.2);
		await ask('q14');
		await ask('q16');
		const there = log.scrollTop;
		switchTo('canvass');
		expect([log.children.length, log.scrollTop]).toEqual([5, y]);
		switchTo('registration');
		expect([log.children.length, log.scrollTop]).toEqual([5, there]);
		await pass(500);
		expect(log.opacity).toBe(1);
	});

	it("gets no one else's answer: it lands where it was asked, and moves nothing here", async () => {
		await ask('q08');
		void submit(question('q02'), 'canvass', pools.canvass, 'q02');
		await pass(100);
		switchTo('registration');
		await pass(4000);
		expect(chat.threads.registration).toEqual([]);
		expect(chat.threads.canvass[1].status).toBe('done');
		expect(chat.busy).toBe(false);
		expect(log.scrollTop).toBe(0);
		switchTo('canvass');
		expect(at(last('me'))).toBeGreaterThanOrEqual(0);
		expect(log.scrollTop).toBeGreaterThan(0);
	});
});

describe('Clear chat', () => {
	it("empties this program's conversation alone, from its top", async () => {
		await ask('q08');
		switchTo('registration');
		await ask('q14');
		await ask('q15');
		const y = top(row);
		clear('registration');
		expect(chat.threads.registration).toEqual([]);
		expect(chat.threads.canvass.length).toBe(1);
		expect(log.scrollTop).toBe(0);
		expect(top(row), 'the row under it slides from where it stood').toBeCloseTo(y, 3);
		expect(log.children[0].opacity, 'the note eases in').toBe(0);
		await pass(1000);
		expect(top(row)).toBe(y + 30);
		await ask('q14');
		expect(at(last('me')), 'and the next question starts from there').toBeLessThanOrEqual(120);
	});

	it('waits for an answer on its way', async () => {
		const asked = ask('q04');
		clear('canvass');
		expect(thread().length).toBe(1);
		await asked;
		clear('canvass');
		expect(thread()).toEqual([]);
	});

	it('works with the chat off screen', async () => {
		await ask('q08');
		leave();
		clear('canvass');
		open('canvass');
		expect([thread().length, log.scrollTop]).toEqual([0, 0]);
	});
});

describe('what an answer opens', () => {
	/** Two tall answers, scrolled to the first one's tool calls. */
	async function reading() {
		await ask('q08');
		await ask('q05');
		const bubble = log.children[2];
		const [tools, sources] = bubble.children;
		log.scrollTop = tools.offsetTop + bubble.offsetTop - 200;
		readPlace();
		return { bubble, tools, sources, next: log.children[3] };
	}
	const open1 = (held: El, change: () => void, fresh: El[] = [], into?: () => El | null) => changeIn(dom(held), change, () => fresh.map(dom), into && (() => dom(into())));

	it('leaves what was tapped where it is, and slides what is under it as its bubble opens', async () => {
		const { bubble, tools, sources, next } = await reading();
		const y = { tools: top(tools), sources: top(sources), next: top(next), scroll: log.scrollTop };
		const rows = new El('rows', 0);
		open1(tools, () => (thread()[0].now.tools = true), [rows]);
		expect(tools.h).toBe(228);
		expect(top(tools)).toBe(y.tools);
		expect(log.scrollTop).toBe(y.scroll);
		expect(top(sources)).toBeCloseTo(y.sources, 3);
		expect(top(next)).toBeCloseTo(y.next, 3);
		expect(bubble.cut).toBe(200);
		expect(bubble.anims.at(-1)!.duration).toBe(slideTime(200));
		expect(rows.opacity, "what's new in it eases in").toBe(0);
		await pass(1000);
		expect([top(tools), top(sources), top(next)]).toEqual([y.tools, y.sources + 200, y.next + 200]);
		expect(bubble.cut).toBe(0);
	});

	it('is kept as the place he left, over another page', async () => {
		const { tools } = await reading();
		open1(tools, () => (thread()[0].now.tools = true));
		const y = log.scrollTop;
		leave();
		open('canvass');
		expect(log.scrollTop).toBe(y);
	});

	it('keeps what was tapped in place when the browser scrolls the chat itself as it changes', async () => {
		const { tools } = await reading();
		const y = top(tools);
		open1(tools, () => (log.scrollTop += 60));
		expect(top(tools)).toBe(y);
		await pass(1000);
		expect(top(tools), 'to stay').toBe(y);
	});

	it('closed at the end of the chat, comes down to where it can be as a slide', async () => {
		await ask('q08');
		const [tools] = last('answer').children;
		open1(tools, () => (thread()[0].now.tools = true));
		log.scrollTop = 1e6;
		readPlace();
		await pass(1000);
		const y = top(tools);
		open1(tools, () => (thread()[0].now.tools = false));
		expect(top(tools)).toBeCloseTo(y, 3);
		await pass(1000);
		expect(top(tools)).toBe(y + 200);
		expect(log.scrollTop).toBe(log.scrollHeight - VIEW);
	});

	it('brings a card into view by as much as it takes, and no more', async () => {
		const { tools, sources } = await reading();
		// The card at the end of the sources, under the log's edge: 200 px over the tool calls, 428 of sources.
		const card = new El('card', 0);
		const show = () => {
			thread()[0].now.sources = true;
			flushSync();
			card.h = 100;
			sources.h = 328;
			sources.put([card]);
		};
		open1(sources, show, [], () => card);
		await pass(1000);
		expect(card.getBoundingClientRect().bottom, 'just inside the lower edge').toBe(log.getBoundingClientRect().bottom - 24);
		// In view already: nothing moves.
		const y = log.scrollTop;
		open1(sources, () => {}, [], () => card);
		expect(log.scrollTop).toBe(y);
		// Over the upper edge: down to just inside it.
		log.scrollTop += 400;
		open1(sources, () => {}, [], () => card);
		await pass(1000);
		expect(at(card)).toBe(24);
		// Taller than the log: its top, never its end.
		card.h = 900;
		log.scrollTop -= 200;
		open1(sources, () => {}, [], () => card);
		await pass(1500);
		expect(at(card)).toBe(24);
		expect(tools.h).toBe(28);
	});

	it('is all in its place at once on the tour, and still slides to a card', async () => {
		const { bubble, tools, sources, next } = await reading();
		page.tour = 'on';
		const y = { tools: top(tools), sources: top(sources), next: top(next) };
		const rows = new El('rows');
		open1(tools, () => (thread()[0].now.tools = true), [rows]);
		expect([top(tools), top(sources), top(next)]).toEqual([y.tools, y.sources + 200, y.next + 200]);
		expect(bubble.cut).toBe(0);
		expect([rows.opacity, rows.slid], "what's new only fades in").toEqual([0, 0]);
		log.scrollTop -= 250;
		const from = top(sources);
		open1(sources, () => {}, [], () => sources);
		expect(top(sources)).toBeCloseTo(from, 3);
		await pass(1000);
		expect(top(sources)).toBeLessThan(from);
	});

	it('leaves his place where it brought him', async () => {
		const { tools, sources } = await reading();
		const y = log.scrollTop;
		log.scrollTop -= 200;
		open1(tools, () => (thread()[0].now.tools = true), [], () => sources);
		expect(log.scrollTop).not.toBe(y - 200);
		const there = log.scrollTop;
		leave();
		open('canvass');
		expect(log.scrollTop).toBe(there);
	});

	it('is just there with reduced motion', async () => {
		const { bubble, tools } = await reading();
		page.reduced = true;
		for (const c of [...log.children, ...bubble.children]) c.anims = [];
		const y = top(tools);
		const rows = new El('rows');
		open1(tools, () => (thread()[0].now.tools = true), [rows]);
		expect(top(tools)).toBe(y);
		expect([...log.children, ...bubble.children, rows].flatMap((c) => c.anims)).toEqual([]);
	});

	it('only makes the change outside a chat', () => {
		let made = 0;
		const alone = new El('tools', 28);
		open1(alone, () => made++);
		new El('msg', 0, [alone]);
		open1(alone, () => made++);
		expect(made).toBe(2);
		expect(alone.anims).toEqual([]);
	});
});
