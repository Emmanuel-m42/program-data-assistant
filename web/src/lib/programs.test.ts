import { describe, expect, it } from 'vitest';
import recordedJson from '../../../demo/recorded_runs.json';
import { ask, NoRecordedAnswer } from './api';
import { parseProgram, PROGRAM_KEYS, programOf, PROGRAMS } from './programs';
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
		expect(parseProgram(' VR ')).toBe('registration');
		expect(parseProgram('canvass')).toBe('canvass');
		expect(parseProgram('canvassing')).toBe('canvass');
		expect(parseProgram('gotv')).toBe('canvass');
		expect(parseProgram('both')).toBeNull();
		expect(parseProgram('')).toBeNull();
		expect(parseProgram(null)).toBeNull();
		expect(parseProgram(undefined)).toBeNull();
	});
});

describe('the two programs', () => {
	it('are named as the switch and the chat name them, canvassing first', () => {
		expect(PROGRAM_KEYS).toEqual(['canvass', 'registration']);
		expect(PROGRAMS.canvass).toEqual({ label: 'Door to door canvassing', name: 'Riverbend Votes', kind: 'door to door canvass' });
		expect(PROGRAMS.registration).toEqual({ label: 'Voter registration', name: 'Riverbend Registers', kind: 'voter registration drive' });
	});

	it('answer only their own questions, and offer only those when nothing is close', async () => {
		const [canvass, registration] = PROGRAM_KEYS.map((k) => questions.filter((q) => programOf(q) === k));
		const goal = registration.find((q) => q.id === 'q14')!;
		await expect(ask(goal.question, registration)).resolves.toMatchObject({ recorded: { id: 'q14' }, matchedExactly: true });
		const asked = await ask(goal.question, canvass).catch((e) => e);
		if (asked instanceof NoRecordedAnswer) expect(asked.nearest.every((q) => canvass.includes(q))).toBe(true);
		else expect(canvass).toContain(asked.recorded);
		const none = await ask('duplicate registrants phone confirmation goal', canvass.filter((q) => q.category === 'pace')).catch((e) => e);
		expect(none).toBeInstanceOf(NoRecordedAnswer);
		expect(none.nearest.length).toBeGreaterThan(0);
		expect(none.nearest.every((q: { category: string }) => q.category === 'pace')).toBe(true);
		// With no program named, every recorded question is there to answer.
		await expect(ask(goal.question)).resolves.toMatchObject({ recorded: { id: 'q14' } });
	});
});
