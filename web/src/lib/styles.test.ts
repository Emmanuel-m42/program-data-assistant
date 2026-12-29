// Which stylesheets are asked for again, how often, and how long a page waits for them. That the app
// opens without them, in a browser, is tests/styles.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const HERE = 'https://app.test';
const LOADED = { cssRules: ['a rule'] };
const EMPTY = { cssRules: [] };
/** What a browser gives for a request with no answer at all. */
const UNREADABLE = {
	get cssRules(): string[] {
		throw new Error('SecurityError');
	}
};

let head: Link[];
let app: EventTarget;
class Link extends EventTarget {
	constructor(
		readonly href: string,
		readonly sheet: { cssRules: string[] } | null,
		readonly rel = 'stylesheet'
	) {
		super();
	}
	cloneNode() {
		return new Link(this.href, null, this.rel);
	}
	replaceWith(other: Link) {
		head[head.indexOf(this)] = other;
	}
}

let styles: typeof import('./styles.ts');
beforeEach(async () => {
	vi.useFakeTimers();
	head = [];
	app = new EventTarget();
	vi.stubGlobal('location', { origin: HERE });
	vi.stubGlobal('addEventListener', app.addEventListener.bind(app));
	vi.stubGlobal('document', {
		querySelectorAll: (which: string) => head.filter((l) => which === `link[rel="${l.rel}"]`)
	});
	vi.resetModules(); // it remembers what it asked for as long as the app is open
	styles = await import('./styles.ts');
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

/** Vite's word that something of a page's didn't load. True: the app says to carry on without it. */
function failed(payload: unknown): boolean {
	const event = Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload });
	app.dispatchEvent(event);
	return event.defaultPrevented;
}
const noStyles = (href: string) => failed(new Error(`Unable to preload CSS for ${href}`));
/** The page's wait is over within `ms`. */
async function over(ms = 0): Promise<boolean> {
	let done = false;
	void styles.stylesComing()?.then(() => (done = true));
	await vi.advanceTimersByTimeAsync(ms);
	return done;
}

describe('the stylesheets in the HTML', () => {
	it.each([
		['came back as an error', EMPTY],
		['got no answer', UNREADABLE],
		['has no sheet', null]
	])('asks once more for one that %s, in the same place', (_, sheet) => {
		const before = new Link(`${HERE}/before.css`, LOADED);
		const after = new Link(`${HERE}/after.css`, LOADED);
		const bad = new Link(`${HERE}/shared.css`, sheet);
		head = [before, bad, after];
		styles.watchStyles();
		expect(head.map((l) => l.href)).toEqual([before.href, bad.href, after.href]);
		expect(head[0]).toBe(before);
		expect(head[1]).not.toBe(bad);
		expect(head[2]).toBe(after);
		expect(styles.stylesComing()).toBeDefined();
	});

	it("leaves alone one that loaded, one it can't tell about because it's another site's, and what isn't a stylesheet", () => {
		const links = [new Link(`${HERE}/shared.css`, LOADED), new Link('https://fonts.test/a.css', UNREADABLE), new Link(`${HERE}/icon.svg`, null, 'icon')];
		head = [...links];
		styles.watchStyles();
		links.forEach((l, i) => expect(head[i]).toBe(l));
		expect(styles.stylesComing()).toBeUndefined();
	});
});

describe("a page's own stylesheet", () => {
	const shared = new Link(`${HERE}/shared.css`, LOADED);
	const bad = new Link(`${HERE}/chat.css`, EMPTY);
	beforeEach(() => {
		head = [shared];
		styles.watchStyles();
		head.push(bad); // Vite adds it when the page is asked for
	});

	it('opens the page without it and asks once more, however often it hears of it', () => {
		expect(noStyles(bad.href)).toBe(true);
		const again = head[1];
		expect(again).not.toBe(bad);
		expect(again.href).toBe(bad.href);
		expect(head[0]).toBe(shared);
		expect(noStyles(bad.href)).toBe(true);
		again.dispatchEvent(new Event('error'));
		expect(noStyles(bad.href)).toBe(true);
		expect(head).toEqual([shared, again]);
		expect(head[1]).toBe(again);
	});

	it('opens the page when the link is already gone', () => {
		expect(noStyles(`${HERE}/gone.css`)).toBe(true);
		expect(head[1]).toBe(bad);
		expect(styles.stylesComing()).toBeUndefined();
	});

	it.each([
		['a script', new TypeError('Failed to fetch dynamically imported module: https://app.test/chat.js')],
		['an error that only mentions one', new Error(`Later: Unable to preload CSS for ${HERE}/chat.css`)],
		['an error with no words', {}],
		['no error', undefined]
	])('lets the page fail on %s', (_, payload) => {
		expect(failed(payload)).toBe(false);
		expect(head[1]).toBe(bad);
		expect(styles.stylesComing()).toBeUndefined();
	});
});

describe("a page's wait", () => {
	const ask = (name: string) => {
		head.push(new Link(`${HERE}/${name}.css`, EMPTY));
		noStyles(`${HERE}/${name}.css`);
		return head[head.length - 1];
	};
	beforeEach(() => styles.watchStyles());

	it('is nothing when nothing is being asked for again', () => {
		expect(styles.stylesComing()).toBeUndefined();
	});

	it.each(['load', 'error'])('ends with the second try: %s', async (how) => {
		const again = ask('chat');
		expect(await over(styles.PATIENCE - 1)).toBe(false);
		again.dispatchEvent(new Event(how));
		expect(await over()).toBe(true);
		expect(styles.stylesComing()).toBeUndefined();
	});

	it("doesn't last for a file that takes too long", async () => {
		ask('chat');
		expect(await over(styles.PATIENCE)).toBe(true);
		expect(styles.stylesComing()).toBeUndefined();
	});

	it('is for all of them', async () => {
		const [one, two] = [ask('shared'), ask('chat')];
		one.dispatchEvent(new Event('load'));
		expect(await over()).toBe(false);
		two.dispatchEvent(new Event('load'));
		expect(await over()).toBe(true);
	});
});

it('starts with the app', async () => {
	head = [new Link(`${HERE}/shared.css`, EMPTY)];
	const [bad] = head;
	await import('../hooks.client.ts');
	expect(head[0]).not.toBe(bad);
	expect(noStyles(bad.href)).toBe(true);
});
