import { describe, expect, it } from 'vitest';
import recordedJson from '../../../demo/recorded_runs.json';
import { CATEGORY_STYLE, shortLabel, SHORT } from './chips';
import type { RecordedRuns } from './types';

const questions = (recordedJson as unknown as RecordedRuns).questions;

describe('chips', () => {
	it('gives every recorded question a short label of a few words, with no hyphens', () => {
		for (const q of questions) {
			expect(SHORT[q.id], q.id).toBeTruthy();
			expect(shortLabel(q).split(' ').length, q.id).toBeLessThanOrEqual(6);
			expect(shortLabel(q), q.id).not.toMatch(/[-·–—]/);
		}
	});

	it('has a colour for every category the recorded questions use', () => {
		for (const q of questions) expect(CATEGORY_STYLE[q.category], q.category).toBeTruthy();
	});
});
