// The unit tests' environment: Node, with the app built as a browser gets it, so Svelte really draws a
// change. The page itself is tests/page.ts.
import type { Environment } from 'vitest/runtime';

export default {
	name: 'client',
	viteEnvironment: 'client',
	setup: () => ({ teardown() {} })
} satisfies Environment;
