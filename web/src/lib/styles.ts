// A stylesheet that won't load is no reason to show nothing: the chat still answers without it. So the app
// opens anyway and asks for the file once more, never twice. Scripts are left alone: without one the page
// can't work, and the error page says so.

/** How long a page waits for the second try before it shows without its styles. A page that shows first
 * and is styled after moves under its reader; past this, that's better than looking at nothing. */
export const PATIENCE = 2000;

const asked = new Set<string>();
const coming = new Set<Promise<void>>();

/** Nothing in it: the request failed. (Its rules can't be read at all when there was no answer.) */
function empty(link: HTMLLinkElement): boolean {
	try {
		return !link.sheet?.cssRules.length;
	} catch {
		return true;
	}
}

/** Asks for a stylesheet again, in the same place among the others: which rule wins depends on it. By an
 * address of its own: while a page is loading, WebKit can answer the same one from the failure it has. The
 * failed link stays, or Vite would find the file missing and ask for it a third time. */
function askAgain(link: HTMLLinkElement) {
	if (asked.has(link.href)) return;
	asked.add(link.href);
	const again = link.cloneNode() as HTMLLinkElement;
	const address = new URL(link.href);
	address.search = 'again';
	again.href = address.href;
	const over = new Promise<void>((done) => {
		again.addEventListener('load', () => done());
		again.addEventListener('error', () => done());
		setTimeout(done, PATIENCE);
	}).then(() => {
		coming.delete(over);
	});
	coming.add(over);
	link.after(again);
}

/** What a page waits for before it shows: the second tries under way, or nothing. */
export function stylesComing(): Promise<unknown> | undefined {
	return coming.size ? Promise.all(coming) : undefined;
}

/** From the app's start (hooks.client.ts), before any page of it loads. */
export function watchStyles() {
	const links = () => Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'));
	// The ones in the HTML are over by now, loaded or not: a script waits for the stylesheets above it.
	// Another site's never lets its rules be read, so there's no telling, and it's left alone.
	for (const link of links()) if (new URL(link.href).origin === location.origin && empty(link)) askAgain(link);
	// A page's own come with it, and Vite takes one that fails for the page failing, unless it's told not to.
	// It can say so more than once for the same file.
	addEventListener('vite:preloadError', (event) => {
		const href = /^Unable to preload CSS for (.+)$/.exec(event.payload?.message)?.[1];
		if (!href) return;
		event.preventDefault();
		const link = links().find((l) => l.href === href);
		if (link) askAgain(link);
	});
}
