// Which program the app shows, picked with the switch in the header. A link can name one
// (?program=registration); otherwise the browser keeps the last pick. Door to door canvassing first.
import { parseProgram, type ProgramKey } from './programs';

const STORE = 'pda:program';

function initial(): ProgramKey {
	if (typeof window === 'undefined') return 'canvass';
	const linked = parseProgram(new URLSearchParams(window.location.search).get('program'));
	if (linked) return linked;
	try {
		return parseProgram(window.localStorage.getItem(STORE)) ?? 'canvass';
	} catch {
		return 'canvass';
	}
}

export const program = $state<{ key: ProgramKey }>({ key: initial() });

export function setProgram(key: ProgramKey) {
	program.key = key;
	try {
		window.localStorage.setItem(STORE, key);
	} catch {
		// Private browsing or a full store: the switch still works, it just isn't kept.
	}
}
