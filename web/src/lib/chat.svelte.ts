// The conversations, one per program, and each one's place on screen. Kept here rather than in the
// chat page, so a look at Offices or How it's tested, or at the other program, loses neither: he comes
// back to where he was reading, and an answer on its way still lands.
import { flushSync } from 'svelte';
import { ask, DEMO, NoRecordedAnswer, type Answered } from './api';
import { atRest, easeIn, fadeIn, followNewest, growFrom, newestTop, reduced, scrollBoxTo, slideFrom, stoodIn, touring } from './chat-scroll';
import type { ProgramKey } from './programs';
import type { RecordedQuestion } from './types';

/** What's open in one answer, and the source a number's chip points at. */
export interface AnswerView {
	tools: boolean;
	sources: boolean;
	lit: number | null;
}
const closed = (): AnswerView => ({ tools: false, sources: false, lit: null });

export interface Exchange {
	id: string;
	question: string;
	qid?: string; // the recorded question that answered it
	status: 'loading' | 'done' | 'nomatch' | 'error';
	answered?: Answered;
	nearest?: RecordedQuestion[];
	error?: string;
	showBefore: boolean;
	now: AnswerView;
	before: AnswerView;
}

export const chat = $state<{ threads: Record<ProgramKey, Exchange[]>; draft: string; busy: boolean }>({
	threads: { canvass: [], registration: [] },
	draft: '',
	busy: false
});

// The typing dots show at least this long before an answer, and rest in view a moment after a long
// slide has brought them there.
const TYPING_MS = DEMO ? 650 : 0;
const REST_MS = 200;
// How much of the message before a question stays in sight over a long answer.
const PEEK = 46;
// How far inside the log a source brought into view sits, clear of its edges.
const MARGIN = 24;

// Where each conversation is scrolled, where its last message left it (above that by hand, he's
// reading: `away`), and how many messages it had when it was last on screen.
interface Place {
	top: number;
	placed: number;
	away: boolean;
	shown: number;
}
const place = (): Place => ({ top: 0, placed: 0, away: false, shown: 0 });
const places: Record<ProgramKey, Place> = { canvass: place(), registration: place() };
let log: HTMLElement | null = null;
let showing: ProgramKey = 'canvass';
let dots = { w: 50, h: 34 };
let n = 0;

const count = (key: ProgramKey) => chat.threads[key].reduce((sum, e) => sum + (e.status === 'loading' ? 1 : 2), 0);
const lastQuestion = (el: Element) => Array.from(el.querySelectorAll<HTMLElement>(':scope > .me')).pop() ?? null;
const typingIn = (el: Element) => el.querySelector<HTMLElement>(':scope > .typing');
/** The rows under the log (the suggested questions): they move when one gives up its height. */
const under = (el: Element) => {
	const row = el.nextElementSibling;
	return row ? [row] : [];
};
function settle(el: HTMLElement, p: Place) {
	p.top = el.scrollTop;
	if (!p.away) p.placed = p.top;
}

/** The log is on screen with `key`'s conversation in it: where he left it, or at an answer that landed
 * meanwhile. `switched`: another conversation was there. */
export function show(el: HTMLElement, key: ProgramKey, switched: boolean) {
	log = el;
	showing = key;
	const p = places[key];
	const now = count(key);
	const me = lastQuestion(el);
	if (now > p.shown && !p.away && me) {
		scrollBoxTo(el, newestTop({ y: p.top, view: el.clientHeight, end: el.scrollHeight, start: me.offsetTop, peek: PEEK }));
	} else {
		scrollBoxTo(el, p.top);
	}
	p.shown = now;
	settle(el, p);
	if (switched) fadeIn(el);
}
/** The chat page has closed; the conversations and their places stay. */
export function hide() {
	log = null;
}
/** Where the log is now: where a message left it, or where he scrolled to. Read as it scrolls, and again
 * just before anything changes it: a busy phone says it scrolled late, and an answer landing in that
 * moment would pull him down. */
export function readPlace() {
	if (!log) return;
	const p = places[showing];
	p.top = log.scrollTop;
	p.away = p.top < p.placed - 8 && log.scrollHeight - log.clientHeight - p.top > 8;
}

/** Makes a change to `key`'s conversation. On screen, the log then goes only as far as it must for the
 * newest message, everything on it sliding along from where it stood: a question and its dots, then
 * the answer in the dots' place. An answer taller than the log stops with its question near the top and
 * a little of what came before over it. If he has scrolled up to read while an answer is on its way, he
 * is left there. Says how long the slide takes. */
function say(key: ProgramKey, change: () => void): number {
	const el = log;
	if (!el || showing !== key) {
		change();
		return 0;
	}
	const p = places[key];
	readPlace();
	const was = stoodIn(el.children);
	const rows = stoodIn(under(el));
	const typed = typingIn(el);
	if (typed) dots = { w: typed.offsetWidth, h: typed.offsetHeight };
	flushSync(change);
	const typing = typingIn(el);
	const landed = Boolean(typed && !typing);
	const fresh = Array.from(el.children).filter((c) => !was.has(c) && c !== typing);
	if (!landed) p.away = false;
	const ms = followNewest(el, was, { start: lastQuestion(el), peek: PEEK, stay: p.away });
	slideFrom(rows, under(el));
	fresh.forEach((c, i) => easeIn(c, { from: landed && !i ? dots : null }));
	p.shown = count(key);
	settle(el, p);
	return ms;
}

export async function submit(question: string, key: ProgramKey, pool: RecordedQuestion[], qid?: string) {
	const q = question.trim();
	if (q.length < 3 || chat.busy) return;
	const ex: Exchange = { id: `ex${++n}`, question: q, qid, status: 'loading', showBefore: false, now: closed(), before: closed() };
	// The answer lands in the conversation it was asked in, whatever is on screen by then.
	const i = chat.threads[key].length;
	const slide = say(key, () => {
		chat.busy = true;
		chat.draft = '';
		chat.threads[key].push(ex);
	});
	// The answer waits for its question to have come to rest.
	const pause = new Promise((r) => setTimeout(r, Math.max(TYPING_MS, slide ? slide + REST_MS : 0))).then(() => atRest(log));
	let answer: Partial<Exchange>;
	try {
		const [answered] = await Promise.all([ask(q, pool), pause]);
		answer = { status: 'done', answered, qid: answered.recorded?.id ?? qid };
	} catch (e) {
		await pause;
		if (e instanceof NoRecordedAnswer) answer = { status: 'nomatch', nearest: e.nearest };
		else answer = { status: 'error', error: e instanceof Error ? e.message : String(e) };
	}
	say(key, () => {
		Object.assign(chat.threads[key][i], answer);
		chat.busy = false;
	});
}

export function clear(key: ProgramKey) {
	if (chat.busy) return;
	const rows = log && stoodIn(under(log));
	flushSync(() => (chat.threads[key] = []));
	places[key] = place();
	if (!log || !rows) return;
	scrollBoxTo(log, 0);
	slideFrom(rows, under(log));
	easeIn(log.firstElementChild);
}

/** What comes after `el`, inside the log: what moves when `el` grows or shrinks. */
function after(el: Element, box: Element): Element[] {
	const out: Element[] = [];
	for (let p: Element | null = el; p && p !== box; p = p.parentElement) {
		for (let s = p.nextElementSibling; s; s = s.nextElementSibling) if (p.parentElement !== box) out.push(s);
	}
	return out;
}

/** A change inside an answer (the tool calls or the sources opening; the baseline's answer in place of
 * this one): `held` stays where it is on screen, what's under it slides, the bubble opens down
 * to its new height and what's new in it (`fresh`) eases in. `into`: something to bring into view, by
 * as much as it takes. */
export function changeIn(held: Element, change: () => void, fresh: () => (Element | null)[], into?: () => Element | null) {
	const el = held.closest<HTMLElement>('.log');
	const bubble = held.closest<HTMLElement>('.msg');
	if (!el || !bubble) {
		flushSync(change);
		return;
	}
	readPlace();
	const was = stoodIn([...el.children, held, ...after(held, el)]);
	const height = bubble.offsetHeight;
	flushSync(change);
	const box = el.getBoundingClientRect();
	const card = into?.()?.getBoundingClientRect();
	if (card) {
		// Its top never above the log's, whatever its height.
		const down = Math.min(card.bottom - box.bottom + MARGIN, card.top - box.top - MARGIN);
		const by = down > 0 ? down : card.top < box.top + MARGIN ? card.top - box.top - MARGIN : 0;
		if (Math.abs(by) >= 1) scrollBoxTo(el, el.scrollTop + by);
	} else {
		const by = held.getBoundingClientRect().top - was.get(held)!;
		if (Math.abs(by) >= 1) scrollBoxTo(el, el.scrollTop + by);
	}
	// On the tour a bubble is at its full height at once (growFrom), so what's under it is too: sliding
	// there, it would pass over what has just opened.
	const ms = touring() && !card ? 0 : slideFrom(was, [...el.children, ...after(held, el)], el);
	if (!reduced()) {
		growFrom(bubble, height, el, ms);
		for (const f of fresh()) easeIn(f);
	}
	settle(el, places[showing]);
}
