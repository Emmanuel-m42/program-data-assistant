// Where the chat goes for its newest message, and how long the slide there takes. In a browser:
// tests/chat-place.test.ts.
import { describe, expect, it } from 'vitest';
import { newestTop, slideTime } from './chat-scroll';

const view = 400;
const peek = 46;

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
		expect([20, 300, 600, 1000, 1300, 4000].map(slideTime)).toEqual([350, 450, 600, 725, 943, 1100]);
	});
});
