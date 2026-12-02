// Demo mode: find the recorded question closest to what someone typed.
import type { RecordedQuestion } from './types';

const STOP = new Set([
	'a', 'an', 'and', 'any', 'are', 'as', 'at', 'be', 'by', 'can', 'could', 'did', 'do', 'does', 'for', 'from',
	'get', 'give', 'had', 'has', 'have', 'how', 'if', 'in', 'is', 'it', 'its', 'many', 'me', 'much', 'my', 'of',
	'on', 'or', 'our', 'please', 'should', 'show', 'tell', 'than', 'that', 'the', 'their', 'there', 'this', 'to',
	'up', 'us', 'was', 'we', 'were', 'what', 'whats', 'when', 'where', 'which', 'who', 'whos', 'why', 'will',
	'with', 'would', 'you'
]);

export function words(text: string): string[] {
	return text
		.toLowerCase()
		.replace(/['’]/g, '')
		.split(/[^a-z0-9]+/)
		.filter((w) => w.length > 1 && !STOP.has(w));
}

// Plural and verb endings, so "office" and "offices", "rate" and "rates" count as one word.
function stem(w: string): string {
	if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
	if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
	if (/(ss|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
	if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
	return w;
}

export interface Match {
	question: RecordedQuestion;
	score: number;
	exact: boolean;
}

/** Every question scored by its overlap with the typed words and its keywords, best first. */
export function ranked(typed: string, questions: RecordedQuestion[]): Match[] {
	const typedStems = new Set(words(typed).map(stem));
	if (!typedStems.size) return [];
	return questions
		.map((q) => {
			const own = new Set(words(q.question).map(stem));
			const vocab = new Set([...own, ...q.keywords.flatMap(words).map(stem)]);
			let hits = 0;
			let inText = 0;
			for (const w of typedStems) {
				if (vocab.has(w)) hits++;
				if (own.has(w)) inText++;
			}
			return { question: q, score: hits / typedStems.size, exact: false, inText };
		})
		// Ties go to the question whose own words share more with what was typed.
		.sort((a, b) => b.score - a.score || b.inText - a.inText)
		.map(({ question, score, exact }) => ({ question, score, exact }));
}

/** Exact text first, then overlap with each question's words and keywords. Returns null below the threshold. */
export function matchQuestion(typed: string, questions: RecordedQuestion[], threshold = 0.34): Match | null {
	const norm = (s: string) => words(s).join(' ');
	const t = norm(typed);
	if (!t) return null;
	const exact = questions.find((q) => norm(q.question) === t);
	if (exact) return { question: exact, score: 1, exact: true };
	const best = ranked(typed, questions)[0];
	return best && best.score >= threshold ? best : null;
}

/** The recorded questions nearest to one that didn't match, to offer instead (any word in common). */
export function nearest(typed: string, questions: RecordedQuestion[], n = 3): RecordedQuestion[] {
	return ranked(typed, questions)
		.filter((m) => m.score > 0)
		.slice(0, n)
		.map((m) => m.question);
}
