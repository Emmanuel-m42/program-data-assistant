// A door to door canvass (GOTV) and a voter registration drive never run together, so the app
// switches between two made-up programs; each has its own questions, answers and office numbers.
import type { RecordedQuestion } from './types';

export type ProgramKey = 'canvass' | 'registration';

export const PROGRAMS: Record<ProgramKey, { label: string; name: string; kind: string }> = {
	canvass: { label: 'Door to door canvassing', name: 'Riverbend Votes', kind: 'door to door canvass' },
	registration: { label: 'Voter registration', name: 'Riverbend Registers', kind: 'voter registration drive' }
};

export const PROGRAM_KEYS = Object.keys(PROGRAMS) as ProgramKey[];

/** The program a recorded question belongs to: registration questions are about cards and registrants. */
export function programOf(q: Pick<RecordedQuestion, 'category' | 'question'>): ProgramKey {
	return q.category === 'VR rate' || /registr/i.test(q.question) ? 'registration' : 'canvass';
}

/** A program named in a link (?program=registration) or a saved pick; anything else is null. */
export function parseProgram(v: string | null | undefined): ProgramKey | null {
	const s = v?.trim().toLowerCase();
	if (s === 'canvass' || s === 'canvassing' || s === 'gotv') return 'canvass';
	if (s === 'registration' || s === 'vr') return 'registration';
	return null;
}
