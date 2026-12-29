// How the chat moves: only as far as its newest message needs, and as a slide, never a jump.
//
// From here to the line "This app's own" it's a copy of what ebot.vote's other demo chats use, so the
// demos move alike: change it there first, then here. Three differences:
// - `touring`: this app runs in a frame on that site, and the tour's mark is on the page around it;
// - `stoodIn` takes off a slide whose time is up first (WebKit can read it wrong);
// - a trip past 600 px takes an evener curve (LONG) and a little longer. The answers here run to 1,300
//   px on a phone, and a question asked under one passes all of it: at the shared pace that peaked
//   over 3 px a ms, 126 px in one late frame. Now it's never faster than a 600 px slide, 2 px a ms,
//   up to 1,500 px.
//
// Before a change, read where things stand (stoodIn); after it, before anything paints, followNewest
// scrolls the chat and slides everything there from where it stood, as one move. All of it is on
// transforms, a clip and opacity, so nothing is laid out mid move. Reduced motion: the same places,
// at once.

export const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The site's voice tour is showing this app: what it rings holds still. */
export function touring(): boolean {
	try {
		return window.parent.document.documentElement.dataset.tour === 'on';
	} catch {
		return false; // a page of another origin around it
	}
}

/** Scrolls `box` alone to `top`, at once: what's in it slides there on transforms (slideFrom). */
export function scrollBoxTo(box: Element, top: number) {
	box.scrollTo({ top, behavior: 'instant' });
}

export type Stood = Map<Element, number>;
const slides = new WeakMap<Element, Animation>();
/** Where each of `items` shows on screen now, a slide still running on it included. One whose time is up
 * is taken off first: on a slow phone WebKit can read what it moved as back near where it began, for a
 * while after it has ended, and the next slide would start from there. */
export function stoodIn(items: Iterable<Element>): Stood {
	const list = Array.from(items);
	for (const el of list) {
		const a = slides.get(el);
		const up = a?.playState === 'running' && a.startTime !== null && performance.now() - Number(a.startTime) >= Number(a.effect!.getComputedTiming().endTime);
		if (up || a?.playState === 'finished') a!.cancel();
	}
	return new Map(list.map((el) => [el, el.getBoundingClientRect().top]));
}

/** How long a slide of `px` on screen takes: long enough to follow by eye, 350 to 600 ms, and up to
 * 1,100 over more than a screen. */
export const slideTime = (px: number) => Math.round(px <= 600 ? Math.max(350, 300 + px / 2) : Math.min(1100, Math.max(600 + (px - 600) / 4, px * 0.725)));

/** Where a chat scrolls to for its newest message (all in the box's own pixels): as far as its end,
 * never past `start` (the newest message's top) with `peek` of what came before it still showing,
 * and never back up from `y`, where it is. */
export function newestTop({ y, view, end, start, peek }: { y: number; view: number; end: number; start: number; peek: number }) {
	return Math.max(y, Math.min(end - view, start - peek));
}

// At their fastest, 2.04 and 1.45 times their average speed.
const SLIDE = 'cubic-bezier(.35, .1, .35, 1)';
const LONG = 'cubic-bezier(.33, .12, .62, .97)';
const curve = (px: number) => (px > 600 ? LONG : SLIDE);
/** Runs an animation from the frame after its first is painted: what it moves is drawn on its own the
 * first time, and on a slow phone that takes several frames, which skipped it part way at once. */
function play(el: Element, frames: Keyframe[], options: KeyframeAnimationOptions) {
	const a = el.animate(frames, { fill: 'backwards', ...options });
	a.pause();
	requestAnimationFrame(() => requestAnimationFrame(() => { if (a.playState === 'paused') a.play(); }));
	return a;
}
const scaleOf = (el: Element) => { const h = (el as HTMLElement).offsetHeight; return h ? el.getBoundingClientRect().height / h || 1 : 1; };

/** Slides `items` (outer ones before what's in them) from where they stood to where they are now, and
 * says how long it takes. One that's new comes along with the one before it; one that never shows in
 * `view` (the box they scroll in) on the way is left out. */
export function slideFrom(was: Stood, items: Iterable<Element>, view?: Element): number {
	if (reduced()) return 0;
	const list = Array.from(items);
	for (const el of list) slides.get(el)?.cancel();
	const now = stoodIn(list), moved = new Map<Element, number>();
	const outer = (el: Element) => { for (let p = el.parentElement; p; p = p.parentElement) if (moved.has(p)) return moved.get(p)!; return 0; };
	const own = list.map((el) => {
		const from = was.get(el), out = outer(el);
		const d = from !== undefined ? from - now.get(el)! : moved.get(el.previousElementSibling!) ?? out;
		moved.set(el, d);
		return d - out;
	});
	const far = Math.max(0, ...Array.from(moved.values(), Math.abs));
	if (far < 1) return 0;
	const duration = slideTime(far), v = view?.getBoundingClientRect();
	list.forEach((el, i) => {
		if (Math.abs(own[i]) < 0.5) return;
		const { top, bottom } = el.getBoundingClientRect(), d = moved.get(el)!;
		if (v && (Math.max(bottom, bottom + d) < v.top || Math.min(top, top + d) > v.bottom)) return;
		slides.set(el, play(el, [{ transform: `translateY(${own[i] / scaleOf(el)}px)` }, { transform: 'none' }], { duration, easing: curve(far) }));
	});
	return duration;
}

/** After a message lands in `box`: scrolls it only as far as it must (newestTop), its messages sliding
 * there from where they stood (`was`), and says how long that takes. `start` is the message it never
 * goes past, the last by default; `peek`, how much of what came before stays in sight; `stay` leaves a
 * visitor who has scrolled up to read where they are. */
export function followNewest(box: Element | null | undefined, was: Stood, { start, peek = 0, stay = false }: { start?: Element | null; peek?: number; stay?: boolean } = {}): number {
	const first = start ?? box?.lastElementChild;
	if (!box || !first) return 0;
	if (!stay) {
		// Measured where they're laid out: a slide still running shows them elsewhere.
		for (const el of Array.from(box.children)) slides.get(el)?.cancel();
		const at = (first.getBoundingClientRect().top - box.getBoundingClientRect().top) / scaleOf(box) - box.clientTop + box.scrollTop;
		scrollBoxTo(box, newestTop({ y: box.scrollTop, view: box.clientHeight, end: box.scrollHeight, start: at, peek }));
	}
	return slideFrom(was, box.children, box);
}

/** Something new eases in: a short fade and a small rise. `from` is the size of what it takes the
 * place of (the typing dots): it opens from there instead, its words fading in, so its place is never
 * blank. `after` waits that long first (for what stood there to slide away). On the tour, only the
 * fade: what the tour rings holds still. */
export function easeIn(el: Element | null | undefined, { from, after = 0 }: { from?: { w: number; h: number } | null; after?: number } = {}) {
	if (!el || reduced()) return;
	const still = touring();
	const o = { duration: 260, delay: after, easing: 'ease-out' };
	if (!from) {
		play(el, still ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, translate: '0 10px' }, { opacity: 1, translate: '0 0' }], o);
		return;
	}
	for (const c of Array.from(el.children)) play(c, [{ opacity: 0.2 }, { opacity: 1 }], o);
	if (still) return;
	const { offsetWidth: w, offsetHeight: h } = el as HTMLElement;
	play(el, [
		{ clipPath: `inset(0 ${Math.max(0, w - from.w)}px ${Math.max(0, h - from.h)}px 0 round 16px)` },
		{ clipPath: 'inset(-3px -3px -3px -3px round 16px)' }
	], { duration: 320, delay: after, easing: SLIDE });
}

// ---------- This app's own ----------

/** When everything in `box` has come to rest. A slow phone starts a slide late, so it ends later than
 * slideTime says; a page in the background doesn't run it at all, so 3 s at most. */
export async function atRest(box: Element | null) {
	const running = Array.from(box?.children ?? [], (el) => slides.get(el)).filter((a) => a?.playState === 'running' || a?.playState === 'paused');
	if (running.length) await Promise.race([Promise.allSettled(running.map((a) => a!.finished)), new Promise((r) => setTimeout(r, 3000))]);
}

/** A bubble that has just grown (its details opened) opens down from the height it had. `ms` is how long
 * what's under that takes to slide away: its edge goes all the way with it, or it would cut it off. With
 * nothing under it (0), only as far as `view`, the box it's read in, shows. */
export function growFrom(el: HTMLElement, height: number, view: Element, ms: number) {
	const by = el.offsetHeight - height;
	if (by < 1 || reduced() || touring()) return;
	const past = ms ? 0 : Math.max(0, Math.min(by, el.getBoundingClientRect().bottom - view.getBoundingClientRect().bottom - 24));
	play(el, [
		{ clipPath: `inset(-3px -3px ${by}px -3px round 16px)` },
		{ clipPath: `inset(-3px -3px ${past || -3}px -3px round 16px)` }
	], { duration: ms || slideTime(by - past), easing: curve(ms ? by : by - past) });
}

/** Another page of the app, or another program's conversation, fades in where the last one was. Not on
 * the tour, which rings something on it straight away. */
export function fadeIn(el: Element | null | undefined) {
	if (!el || reduced() || touring()) return;
	play(el, [{ opacity: 0.2 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
}
