// Which program the app opens on: a link's, else the last pick, else canvassing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let kept: Map<string, string>;
/** The app opened at `link`, in a browser that keeps what it's given (`stores`), or none. */
async function open(link: string, stores = true) {
	const refuse = () => {
		throw new Error('The browser keeps nothing here');
	};
	vi.stubGlobal('window', {
		location: { search: link },
		localStorage: stores ? { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) } : { getItem: refuse, setItem: refuse }
	});
	vi.resetModules();
	return import('./program.svelte');
}
beforeEach(() => void (kept = new Map()));
afterEach(() => void vi.unstubAllGlobals());

describe('the program on screen', () => {
	it('is canvassing the first time', async () => {
		expect((await open('')).program.key).toBe('canvass');
	});

	it('is the one a link names, whatever was picked last', async () => {
		kept.set('pda:program', 'canvass');
		expect((await open('?program=registration')).program.key).toBe('registration');
		kept.set('pda:program', 'registration');
		expect((await open('?office=Northside&program=canvass')).program.key).toBe('canvass');
	});

	it('is the last pick on the next visit', async () => {
		const first = await open('');
		first.setProgram('registration');
		expect(first.program.key).toBe('registration');
		expect((await open('')).program.key).toBe('registration');
		expect((await open('?program=nothing')).program.key, "a link to a program there isn't").toBe('registration');
	});

	it('is canvassing for a kept pick that means nothing now', async () => {
		kept.set('pda:program', 'phones');
		expect((await open('')).program.key).toBe('canvass');
	});

	it('still switches in a browser that keeps nothing', async () => {
		const { program, setProgram } = await open('', false);
		expect(program.key).toBe('canvass');
		setProgram('registration');
		expect(program.key).toBe('registration');
	});

	it('is canvassing where there is no browser, as the site is built', async () => {
		vi.stubGlobal('window', undefined);
		vi.resetModules();
		expect((await import('./program.svelte')).program.key).toBe('canvass');
	});
});
