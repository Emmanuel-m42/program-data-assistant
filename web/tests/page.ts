// A page small enough to run in Node, for src/lib's unit tests: elements in a column, a log that scrolls,
// a clock that goes frame by frame, and animations that are where their curve says they are. The real
// thing, in a browser, is chat-place.test.ts.
import { vi } from 'vitest';

export const FRAME = 16;

/** What the tests set about the page: how large the site shows it, the visitor's settings, the tour's
 * mark on the page around it (`foreign`: that page is another site's), and a slow phone's WebKit: slides
 * say they've ended `late` ms after their time is up, and until a few frames after that what they moved
 * reads as back where it began. */
export const page = { scale: 1, reduced: false, tour: undefined as string | undefined, foreign: false, late: 0 };

const CURVES: Record<string, string> = { 'ease-out': 'cubic-bezier(0, 0, .58, 1)' };
/** How far along a CSS curve is at `t` of its time, both 0 to 1. */
export function along(easing: string, t: number): number {
	const m = /^cubic-bezier\(([^)]+)\)$/.exec(CURVES[easing] ?? easing);
	if (!m) throw new Error(`Not a curve: "${easing}"`);
	const [x1, y1, x2, y2] = m[1].split(',').map(Number);
	const at = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s ** 2 * (1 - s) + s ** 3;
	let lo = 0;
	let hi = 1;
	for (let i = 0; i < 40; i++) {
		const mid = (lo + hi) / 2;
		if (at(x1, x2, mid) < t) lo = mid;
		else hi = mid;
	}
	return at(y1, y2, lo);
}

export class Anim {
	playState = 'running';
	startTime: number | null = null;
	finished: Promise<void>;
	#end = { finish: () => {}, cancel: (_: Error) => {} };
	effect = { getComputedTiming: () => ({ endTime: this.delay + this.duration }) };
	constructor(
		readonly frames: Record<string, string | number>[],
		readonly options: { duration: number; delay?: number; easing: string; fill?: string }
	) {
		this.finished = new Promise((finish, cancel) => (this.#end = { finish, cancel }));
		this.finished.catch(() => {});
		this.play();
	}
	get duration() {
		return this.options.duration;
	}
	get delay() {
		return this.options.delay ?? 0;
	}
	pause() {
		this.playState = 'paused';
	}
	play() {
		this.playState = 'running';
		// A browser says when it started from the next frame on.
		requestAnimationFrame(() => {
			if (this.playState !== 'running' || this.startTime !== null) return;
			this.startTime = performance.now();
			setTimeout(() => {
				if (this.playState !== 'running') return;
				this.playState = 'finished';
				this.#end.finish();
			}, this.delay + this.duration + page.late);
		});
	}
	cancel() {
		if (this.playState === 'idle') return;
		this.playState = 'idle';
		this.#end.cancel(new Error('cancelled'));
	}
	/** How far along it is, or null when it changes nothing. */
	get progress(): number | null {
		if (this.playState === 'idle') return null;
		const t = this.startTime === null ? 0 : performance.now() - this.startTime;
		if (t < this.delay) return this.options.fill === 'backwards' ? 0 : null;
		const over = t - this.delay - this.duration;
		if (over >= 0) return page.late && over < page.late + 3 * FRAME ? 0 : null;
		return along(this.options.easing, (t - this.delay) / this.duration);
	}
	/** Between its two frames now, by the number `read` finds in each; null when it changes nothing. */
	now(read: (frame: Record<string, string | number>) => number | null): number | null {
		const p = this.progress;
		const [a, b] = [read(this.frames[0]), read(this.frames[1])];
		return p === null || a === null || b === null ? null : a + (b - a) * p;
	}
}

const down = (f: Record<string, string | number>) => {
	if (f.transform === 'none') return 0;
	const m = /^translateY\((-?[\d.e+-]+)px\)$/.exec(String(f.transform ?? '')) ?? /^0 (-?[\d.]+)(?:px)?$/.exec(String(f.translate ?? ''));
	return m ? Number(m[1]) : null;
};
const inset = (side: 0 | 1 | 2 | 3) => (f: Record<string, string | number>) => {
	const m = /^inset\((\S+) (\S+) (\S+) (\S+) round 16px\)$/.exec(String(f.clipPath ?? ''));
	return m ? parseFloat(m[side + 1]) : null;
};

/** An element: `h` px of its own words, then what's in it, one under the other. With a `view` it's that
 * tall and scrolls. */
export class El {
	parentElement: El | null = null;
	children: El[] = [];
	anims: Anim[] = [];
	clientTop = 0;
	view: number | null = null;
	offsetWidth = 300;
	#y = 0;
	constructor(
		readonly name: string,
		public h = 0,
		children: El[] = []
	) {
		this.put(children);
	}
	/** Draws `children` in it, in place of what was there. */
	put(children: El[]) {
		for (const c of this.children) c.parentElement = null;
		this.children = children;
		for (const c of children) c.parentElement = this;
	}
	get firstElementChild(): El | null {
		return this.children[0] ?? null;
	}
	get lastElementChild(): El | null {
		return this.children.at(-1) ?? null;
	}
	#beside(by: number): El | null {
		const all = this.parentElement?.children ?? [];
		return all[all.indexOf(this) + by] ?? null;
	}
	get previousElementSibling() {
		return this.#beside(-1);
	}
	get nextElementSibling() {
		return this.#beside(1);
	}
	matches(selector: string) {
		return selector.split('.').filter(Boolean).every((c) => this.name.split(' ').includes(c));
	}
	closest(selector: string): El | null {
		return this.matches(selector) ? this : (this.parentElement?.closest(selector) ?? null);
	}
	/** Only what the app asks for: ":scope > .name". */
	querySelectorAll(selector: string) {
		const m = /^:scope > (\S+)$/.exec(selector);
		if (!m) throw new Error(`Not a selector this page knows: "${selector}"`);
		return this.children.filter((c) => c.matches(m[1]));
	}
	querySelector(selector: string) {
		return this.querySelectorAll(selector)[0] ?? null;
	}
	get #inside(): number {
		return this.h + this.children.reduce((sum, c) => sum + c.offsetHeight, 0);
	}
	get offsetHeight(): number {
		return this.view === null ? this.#inside : this.view + 2 * this.clientTop;
	}
	get clientHeight() {
		return this.view ?? this.#inside;
	}
	get scrollHeight() {
		return Math.max(this.clientHeight, this.#inside);
	}
	get offsetTop(): number {
		const all = this.parentElement?.children ?? [];
		return (this.parentElement?.h ?? 0) + all.slice(0, all.indexOf(this)).reduce((sum, c) => sum + c.offsetHeight, 0);
	}
	get scrollTop() {
		return Math.max(0, Math.min(this.#y, this.scrollHeight - this.clientHeight));
	}
	set scrollTop(y: number) {
		this.#y = y;
		this.#y = this.scrollTop;
	}
	/** At once, or, as this page's style has it, over a while. */
	scrollTo({ top, behavior }: { top: number; behavior?: string }) {
		if (behavior === 'instant') this.scrollTop = top;
		else setTimeout(() => (this.scrollTop = top), 300);
	}
	#shown(read: (f: Record<string, string | number>) => number | null, none: number) {
		return this.anims.reduce((v, a) => a.now(read) ?? v, none);
	}
	/** How see through it is, 0 to 1. */
	get opacity() {
		return this.#shown((f) => (f.opacity === undefined ? null : Number(f.opacity)), 1);
	}
	/** How much of it an animation cuts off at its bottom, or at its right. */
	get cut() {
		return this.#shown(inset(2), 0);
	}
	get cutRight() {
		return this.#shown(inset(1), 0);
	}
	/** How far an animation has it from its place, down. */
	get slid() {
		return this.anims.reduce((sum, a) => sum + (a.now(down) ?? 0), 0);
	}
	get #top(): number {
		const p = this.parentElement;
		return (p ? p.#top + (p.clientTop + this.offsetTop - p.scrollTop) * page.scale : 100) + this.slid * page.scale;
	}
	getBoundingClientRect() {
		const top = this.#top;
		const height = this.offsetHeight * page.scale;
		return { top, height, bottom: top + height };
	}
	animate(frames: Record<string, string | number>[], options: Anim['options']) {
		const a = new Anim(frames, options);
		this.anims.push(a);
		return a;
	}
	/** Its animations that haven't ended or been taken off. */
	get moving() {
		return this.anims.filter((a) => a.playState === 'running' || a.playState === 'paused');
	}
}

/** The page's elements stand in for the browser's in the app's own code. */
export const dom = (el: El | null) => el as unknown as HTMLElement;

/** Before each test: the clock at 0, and the page as a visitor with no settings of their own has it. */
export function openPage() {
	Object.assign(page, { scale: 1, reduced: false, tour: undefined, foreign: false, late: 0 });
	vi.useFakeTimers({ now: 0 });
	vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => setTimeout(() => f(performance.now()), FRAME - (performance.now() % FRAME)));
	vi.stubGlobal('window', {
		matchMedia: (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' && page.reduced }),
		parent: {
			get document() {
				if (page.foreign) throw new Error('Blocked a frame from reaching a page of another origin');
				return { documentElement: { dataset: { tour: page.tour } } };
			}
		}
	});
}
export function closePage() {
	vi.useRealTimers();
	vi.unstubAllGlobals();
}

/** Lets `ms` go by, frame by frame; `each` looks at every one of them. */
export async function pass(ms: number, each: () => void = () => {}) {
	for (const end = performance.now() + ms; performance.now() < end; ) {
		await vi.advanceTimersByTimeAsync(Math.min(FRAME, end - performance.now()));
		each();
	}
}
