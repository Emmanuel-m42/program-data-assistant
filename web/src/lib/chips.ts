// The suggested questions as short chips: a few words each, coloured by the kind of question, so the
// type is clear at a glance. Picking one asks the full recorded question, which the chat then shows.
import type { RecordedQuestion } from './types';

/** Each category's label and colour (dark enough for white text and for text on white). */
export const CATEGORY_STYLE: Record<string, { label: string; color: string }> = {
	pace: { label: 'Pace', color: '#1f5fa8' },
	staffing: { label: 'Staffing', color: '#2e7d32' },
	'office siting': { label: 'Office siting', color: '#6a4c9c' },
	'door gaps': { label: 'Door gaps', color: '#a35a00' },
	QC: { label: 'QC', color: '#b3261e' },
	'VR rate': { label: 'Registration rate', color: '#00797a' },
	payroll: { label: 'Payroll', color: '#4f5b66' },
	'client report': { label: 'Client report', color: '#a3175a' }
};

const FALLBACK = { label: 'Other', color: '#4f5b66' };
export const categoryStyle = (c: string) => CATEGORY_STYLE[c] ?? FALLBACK;

/** The chip's words for each recorded question; a question with none shows its own text. */
export const SHORT: Record<string, string> = {
	q01: 'On track for goal',
	q02: 'Offices missing goal',
	q03: 'Extra shifts needed',
	q04: 'Regular canvassers',
	q05: 'More doors or a second pass',
	q06: 'Where to open a fourth office',
	q07: 'Client report vs our dashboard',
	q08: 'Untouched precincts',
	q09: 'Contact rates this week',
	q10: 'Cost per door by office',
	q11: 'Flash knocking flags',
	q12: 'Shifts to talk about today',
	q13: 'Better or worse each week',
	q14: 'On track for the card goal',
	q15: 'Offices under cards per hour',
	q16: 'Duplicate registrations',
	q17: 'What the QC calls found',
	q18: 'Overtime and hours to fix',
	q19: 'This week for the client report'
};

export const shortLabel = (q: Pick<RecordedQuestion, 'id' | 'question'>) => SHORT[q.id] ?? q.question;
