import { describe, expect, it } from 'vitest';
import recordedJson from '../../../demo/recorded_runs.json';
import { matchQuestion, nearest } from './match';
import type { RecordedRuns } from './types';

const questions = (recordedJson as unknown as RecordedRuns).questions;

describe('matchQuestion', () => {
	it('matches every recorded question to itself exactly', () => {
		for (const q of questions) {
			const m = matchQuestion(q.question, questions);
			expect(m?.question.id).toBe(q.id);
			expect(m?.exact).toBe(true);
		}
	});

	it('ignores case and punctuation for an exact match', () => {
		const m = matchQuestion('WHICH offices will miss their goal and by how much', questions);
		expect(m?.question.id).toBe('q02');
		expect(m?.exact).toBe(true);
	});

	it('finds a close paraphrase by keywords', () => {
		expect(matchQuestion("who's over 40 hours for overtime this week?", questions)?.question.id).toBe('q18');
		expect(matchQuestion('duplicate registrations by canvasser', questions)?.question.id).toBe('q16');
		expect(matchQuestion('where should a fourth office go', questions)?.question.id).toBe('q06');
	});

	it('treats singular and plural as one word', () => {
		// "office" vs "offices", "door goal" vs "goal": the ebot.vote audit's typed question (2026-12-02).
		expect(matchQuestion('Which office has the biggest gap to its door goal?', questions)?.question.id).toBe('q02');
		expect(matchQuestion('what is our contact rate', questions)?.question.id).toBe('q09');
	});

	it('offers the nearest questions when nothing matches', () => {
		expect(matchQuestion('staff morale and the pizza budget', questions)).toBeNull();
		const near = nearest('staff morale and the pizza budget', questions);
		expect(near.length).toBeGreaterThan(0);
		expect(near.length).toBeLessThanOrEqual(3);
		expect(nearest('what is the weather in Paris tomorrow', questions)).toEqual([]);
	});

	it('returns nothing for an unrelated question', () => {
		expect(matchQuestion('what is the weather in Paris tomorrow', questions)).toBeNull();
		expect(matchQuestion('?!', questions)).toBeNull();
	});
});
