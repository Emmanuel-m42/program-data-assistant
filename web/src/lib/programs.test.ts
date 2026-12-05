import { describe, expect, it } from 'vitest';
import recordedJson from '../../../demo/recorded_runs.json';
import { parseProgram, programOf } from './programs';
import type { RecordedRuns } from './types';

const questions = (recordedJson as unknown as RecordedRuns).questions;

describe('programOf', () => {
	it('puts the registration questions in the voter registration program and the rest in canvassing', () => {
		const vr = questions.filter((q) => programOf(q) === 'registration').map((q) => q.id);
		expect(vr).toEqual(['q14', 'q15', 'q16', 'q17']);
		expect(questions.filter((q) => programOf(q) === 'canvass').length).toBe(questions.length - vr.length);
	});
});

describe('parseProgram', () => {
	it('reads the link and saved names, and nothing else', () => {
		expect(parseProgram('registration')).toBe('registration');
		expect(parseProgram('VR')).toBe('registration');
		expect(parseProgram('canvass')).toBe('canvass');
		expect(parseProgram('gotv')).toBe('canvass');
		expect(parseProgram('both')).toBeNull();
		expect(parseProgram(null)).toBeNull();
	});
});
