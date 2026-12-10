<script lang="ts">
	import { tick } from 'svelte';
	import { ask, CATEGORIES, DEMO, NoRecordedAnswer, recorded, type Answered } from '#lib/api.ts';
	import Answer from '#lib/components/Answer.svelte';
	import { program } from '#lib/program.svelte.ts';
	import { programOf, PROGRAMS, type ProgramKey } from '#lib/programs.ts';
	import type { RecordedQuestion } from '#lib/types.ts';

	interface Exchange {
		id: string;
		question: string;
		qid?: string; // the recorded question that answered it
		status: 'loading' | 'done' | 'nomatch' | 'error';
		answered?: Answered;
		nearest?: RecordedQuestion[];
		error?: string;
		showBefore: boolean;
	}

	// One conversation per program; the switch in the title bar picks which one is on screen.
	let threads: Record<ProgramKey, Exchange[]> = $state({ canvass: [], registration: [] });
	let draft = $state('');
	let busy = $state(false);
	let n = 0;
	let log: HTMLDivElement | undefined = $state();

	const exchanges = $derived(threads[program.key]);
	const info = $derived(PROGRAMS[program.key]);
	const pool = $derived(recorded.questions.filter((q) => programOf(q) === program.key));
	// The suggested questions in the evals' category order; one already answered in this chat leaves the row.
	const asked = $derived(new Set(exchanges.map((e) => e.qid)));
	const chips = $derived(
		CATEGORIES.flatMap((c) => pool.filter((q) => q.category === c)).concat(
			pool.filter((q) => !(CATEGORIES as readonly string[]).includes(q.category))
		).filter((q) => !asked.has(q.id))
	);

	// A recorded answer comes back after a short pause, like the other demos' chats.
	const pause = () => new Promise((r) => setTimeout(r, DEMO ? 650 : 0));

	async function submit(question: string, qid?: string) {
		const q = question.trim();
		if (q.length < 3 || busy) return;
		busy = true;
		draft = '';
		// The answer lands in the conversation it was asked in, even if the program is switched meanwhile.
		const thread = threads[program.key];
		const from = pool;
		const ex: Exchange = { id: `ex${++n}`, question: q, qid, status: 'loading', showBefore: false };
		thread.push(ex);
		const i = thread.length - 1;
		await tick();
		showLatest(ex.id);
		try {
			const [answered] = await Promise.all([ask(q, from), pause()]);
			thread[i].answered = answered;
			thread[i].qid = answered.recorded?.id ?? qid;
			thread[i].status = 'done';
		} catch (e) {
			if (e instanceof NoRecordedAnswer) {
				thread[i].status = 'nomatch';
				thread[i].nearest = e.nearest;
			} else {
				thread[i].status = 'error';
				thread[i].error = e instanceof Error ? e.message : String(e);
			}
		} finally {
			busy = false;
		}
		await tick();
		showLatest(ex.id);
	}

	// The question just asked goes to the top of the conversation, so its answer reads from the start.
	function showLatest(id: string) {
		const el = document.getElementById(id);
		if (log && el) log.scrollTo({ top: el.offsetTop - 8, behavior: 'smooth' });
	}

	function clear() {
		if (!busy) threads[program.key] = [];
	}

	function onSubmit(e: SubmitEvent) {
		e.preventDefault();
		submit(draft);
	}

	// The chip row scrolls sideways; arrows and fades at its ends say there's more.
	let row: HTMLDivElement | undefined = $state();
	let atStart = $state(true);
	let atEnd = $state(false);
	function measure() {
		if (!row) return;
		atStart = row.scrollLeft < 8;
		atEnd = row.scrollLeft + row.clientWidth >= row.scrollWidth - 8;
	}
	const page = (dir: 1 | -1) => row?.scrollBy({ left: dir * row.clientWidth * 0.8, behavior: 'smooth' });
	$effect(() => {
		void chips.length;
		if (!row) return;
		// Measured on the next frame: the arrows it shows or hides change the row's size, and measuring
		// inside the observer's own callback loops it (Safari logs "ResizeObserver loop completed").
		let frame = 0;
		const ro = new ResizeObserver(() => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(measure);
		});
		ro.observe(row);
		// A mouse wheel turned up or down over the row scrolls it sideways; at either end the page gets it back.
		const el = row;
		const onWheel = (e: WheelEvent) => {
			if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
			const max = el.scrollWidth - el.clientWidth;
			const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
			if (max <= 0 || (dy < 0 && el.scrollLeft <= 0) || (dy > 0 && el.scrollLeft >= max - 1)) return;
			e.preventDefault();
			el.scrollLeft += dy;
		};
		el.addEventListener('wheel', onWheel, { passive: false });
		return () => {
			ro.disconnect();
			cancelAnimationFrame(frame);
			el.removeEventListener('wheel', onWheel);
		};
	});
	// A new program starts its row at the beginning.
	$effect(() => {
		void program.key;
		row?.scrollTo({ left: 0 });
		measure();
	});
</script>

<svelte:head><title>Program data assistant</title></svelte:head>

<div class="chat">
	<div class="tools">
		<p class="where"><span class="tag">{info.label}</span>{info.name}</p>
		<button type="button" class="clear" onclick={clear} disabled={busy || !exchanges.length}>Clear chat</button>
	</div>

	<div class="log" bind:this={log} aria-live="polite">
		<div class="msg bot note">
			Ask me about {info.name}, a {info.kind}. Pick a question below or type your own: I answer from the program's data
			and documents, and every number links to the rows or passage it came from.
			<span class="data-note">
				Everything here is fictional, and the answers were recorded from a real model in the test runs.
			</span>
		</div>
		{#each exchanges as ex (ex.id)}
			<div class="msg me" id={ex.id}>{ex.question}</div>
			{#if ex.status === 'loading'}
				<div class="msg bot typing" aria-label="The assistant is answering"><i></i><i></i><i></i></div>
			{:else if ex.status === 'nomatch'}
				<div class="msg bot note">
					This demo only has the answers recorded in the test runs, and none of the {info.label.toLowerCase()} ones is
					close to your question.
					{#if ex.nearest?.length}
						The nearest ones:
						<span class="nearest">
							{#each ex.nearest as q (q.id)}
								<button type="button" class="pill" disabled={busy} onclick={() => submit(q.question, q.id)}>{q.question}</button>
							{/each}
						</span>
					{:else}
						Try one of the suggested questions below.
					{/if}
				</div>
			{:else if ex.status === 'error'}
				<div class="msg bot note">Something went wrong: {ex.error}</div>
			{:else if ex.answered}
				{@const a = ex.answered}
				<div class="msg bot answer" class:refused={a.response.refused}>
					{#if a.recorded && !a.matchedExactly}
						<p class="matched">The closest recorded question: “{a.recorded.question}”</p>
					{/if}
					{#if a.recorded?.baseline}
						<div class="toggle" role="group" aria-label="Which run to show">
							<button type="button" aria-pressed={!ex.showBefore} onclick={() => (ex.showBefore = false)}>Current</button>
							<button type="button" aria-pressed={ex.showBefore} onclick={() => (ex.showBefore = true)}>Before (first baseline)</button>
						</div>
					{/if}
					{#if ex.showBefore && a.recorded?.baseline}
						{@const b = a.recorded.baseline}
						<Answer
							id={`${ex.id}-b`}
							answer={b.answer}
							refused={b.refused}
							sources={b.sources}
							toolCalls={b.tool_calls}
							latencyMs={b.latency_ms}
							model="qwen2.5:7b on CPU (baseline)"
							testRun
						/>
					{:else}
						{#if a.recorded && (a.recorded.eval.after?.pass ?? 1) < 1}
							<p class="missed">
								<span class="badge">Scored a miss</span>
								{a.recorded.eval.note ?? 'This answer failed at least one check in the evals.'}
							</p>
						{/if}
						<Answer
							id={ex.id}
							answer={a.response.answer}
							refused={a.response.refused}
							sources={a.response.sources}
							toolCalls={a.response.tool_calls}
							latencyMs={a.response.latency_ms}
							model={a.response.model.replace(/^ollama\//, '')}
							testRun={DEMO}
						/>
					{/if}
				</div>
			{/if}
		{/each}
	</div>

	<div class="suggest" class:at-start={atStart} class:at-end={atEnd}>
		<div class="suggest-h">
			<span class="label">Suggested questions <b>{chips.length}</b></span>
			{#if chips.length && !atEnd}
				<button type="button" class="more" onclick={() => page(1)}>More questions <i aria-hidden="true">→</i></button>
			{/if}
		</div>
		{#if chips.length}
			<div class="chips" bind:this={row} onscroll={measure} role="group" aria-label="Suggested questions">
				{#each chips as q (q.id)}
					<button type="button" class="pill" disabled={busy} onclick={() => submit(q.question, q.id)}>{q.question}</button>
				{/each}
			</div>
			{#if !atStart}<button type="button" class="page prev" aria-label="Earlier questions" onclick={() => page(-1)}>‹</button>{/if}
			{#if !atEnd}<button type="button" class="page next" aria-label="More questions" onclick={() => page(1)}>›</button>{/if}
		{:else}
			<p class="done">That's every recorded {info.label.toLowerCase()} question. Clear chat to start over.</p>
		{/if}
	</div>

	<!-- In demo mode a typed question gets the closest recorded answer, or an honest note when none is close. -->
	<form class="ask" onsubmit={onSubmit}>
		<label for="question" class="visually-hidden">Ask your own question</label>
		<input id="question" type="text" bind:value={draft} placeholder={`Ask about ${info.name}`} autocomplete="off" maxlength="500" />
		<button type="submit" disabled={busy || draft.trim().length < 3}>Send</button>
	</form>
</div>

<style>
	/* The chat fills the body: the label row, the conversation (which scrolls on its own), the chips. */
	.chat {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr) auto auto;
		height: 100%;
		min-height: 0;
		background: var(--bg);
	}
	.tools {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.4rem 1rem;
		padding: 0.45rem 1rem;
		background: #fff;
		border-bottom: 1px solid var(--line);
	}
	.where {
		margin: 0;
		font-family: var(--display);
		font-size: 18px;
		font-weight: 700;
		color: var(--accent-dark);
	}
	.where .tag {
		display: inline-block;
		margin-right: 0.55rem;
		padding: 0.05rem 0.45rem;
		background: var(--accent);
		color: #fff;
		font-size: 13px;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		vertical-align: 2px;
	}
	/* Phones: the switch right above already names the program, so the label row keeps to one line. */
	@media (max-width: 480px) {
		.where .tag {
			display: none;
		}
	}
	.clear {
		min-height: 32px;
		padding: 0.2rem 0.8rem;
		border: 1px solid #c9d1d4;
		background: #fff;
		color: var(--ink);
		font-family: var(--display);
		font-size: 15px;
		font-weight: 700;
		cursor: pointer;
	}
	.clear:hover:not(:disabled) {
		border-color: var(--accent);
	}
	.clear:disabled {
		opacity: 0.45;
		cursor: default;
	}

	.log {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
		min-height: 0;
		overflow-y: auto;
		/* Room under the last answer, so a highlight round it clears the bottom (ebot.vote's tours),
		   also where the site shows the app scaled down. */
		padding: 0.8rem 1rem 3rem;
		overscroll-behavior: contain;
	}
	/* Chat bubbles keep their rounded corners, as on the site's other chats. */
	.msg {
		max-width: min(88%, 720px);
		padding: 0.6rem 0.85rem;
		border-radius: 16px;
		font-family: var(--body);
		font-size: 14px;
		line-height: 1.55;
		overflow-wrap: anywhere;
	}
	.msg.me {
		align-self: flex-end;
		border-bottom-right-radius: 4px;
		background: var(--accent);
		color: #fff;
		scroll-margin-top: 8px;
	}
	.msg.bot {
		align-self: flex-start;
		border: 1px solid #e1e6e8;
		border-left: 3px solid var(--accent);
		border-bottom-left-radius: 4px;
		background: #fff;
		box-shadow: 0 1px 2px rgba(16, 24, 32, 0.05);
	}
	.msg.answer {
		width: min(88%, 720px);
	}
	.msg.refused {
		border-left-color: var(--warn);
	}
	.msg.note {
		color: #4a5559;
	}
	.data-note {
		display: block;
		margin-top: 0.4rem;
		font-size: 12px;
		color: var(--ink-soft);
	}
	.typing {
		display: flex;
		gap: 5px;
		padding: 0.8rem 0.9rem;
	}
	.typing i {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--accent);
		animation: dot 1s infinite ease-in-out;
	}
	.typing i:nth-child(2) {
		animation-delay: 0.15s;
	}
	.typing i:nth-child(3) {
		animation-delay: 0.3s;
	}
	@keyframes dot {
		0%,
		80%,
		100% {
			opacity: 0.25;
			transform: translateY(0);
		}
		40% {
			opacity: 1;
			transform: translateY(-3px);
		}
	}
	.missed {
		margin: 0 0 0.6rem;
		font-size: 12.5px;
		color: var(--ink-soft);
	}
	.badge {
		display: inline-block;
		margin-right: 0.3rem;
		padding: 0 0.45rem;
		border: 1px solid var(--bad);
		color: var(--bad);
		font-family: var(--display);
		font-size: 12px;
		font-weight: 700;
		letter-spacing: 0.05em;
		text-transform: uppercase;
	}
	.toggle {
		display: inline-flex;
		margin-bottom: 0.6rem;
		border: 1px solid var(--teal-dark);
	}
	.toggle button {
		min-height: 28px;
		padding: 0.15rem 0.7rem;
		border: 0;
		background: #fff;
		color: var(--teal-dark);
		font-family: var(--display);
		font-size: 14px;
		font-weight: 700;
		cursor: pointer;
	}
	.toggle button + button {
		border-left: 1px solid var(--teal-dark);
	}
	.toggle button[aria-pressed='true'] {
		background: var(--teal-dark);
		color: #fff;
	}

	/* Suggested questions: one row that scrolls sideways, then the text box. */
	.suggest {
		position: relative;
		min-width: 0;
		padding-top: 0.45rem;
		border-top: 1px solid var(--line);
		background: #fff;
	}
	.suggest-h {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 0 1rem 0.3rem;
	}
	.suggest-h b {
		margin-left: 0.25rem;
		color: var(--ink);
	}
	.more {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		min-height: 32px;
		margin: -0.3rem -0.4rem;
		padding: 0 0.4rem;
		border: 0;
		background: none;
		color: var(--accent-dark);
		font-family: var(--display);
		font-size: 13px;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		cursor: pointer;
	}
	.more:hover {
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.more i {
		font-style: normal;
		animation: nudge 1.4s ease-in-out infinite;
	}
	@keyframes nudge {
		0%,
		100% {
			transform: translateX(0);
		}
		50% {
			transform: translateX(4px);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.more i,
		.typing i {
			animation: none;
		}
	}
	.chips {
		display: flex;
		align-items: stretch;
		gap: 0.45rem;
		overflow-x: auto;
		padding: 0.1rem 1rem 0.6rem;
		scrollbar-width: thin;
		scrollbar-color: var(--accent) #eef1f2;
	}
	/* The full question in a plain rounded pill, all one style, as on the VAN demo. */
	.pill {
		flex: 0 0 auto;
		max-width: 280px;
		min-height: 36px;
		padding: 0.4rem 0.95rem;
		border: 1px solid color-mix(in srgb, var(--accent) 40%, #fff);
		border-radius: 999px;
		background: color-mix(in srgb, var(--accent) 5%, #fff);
		color: var(--ink);
		font-family: var(--body);
		font-size: 13px;
		font-weight: 500;
		line-height: 1.35;
		text-align: left;
		white-space: normal;
		cursor: pointer;
		transition:
			background-color 0.15s,
			border-color 0.15s;
	}
	.pill:hover:not(:disabled) {
		border-color: var(--accent);
		background: color-mix(in srgb, var(--accent) 12%, #fff);
	}
	.pill:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.nearest {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		margin-top: 0.45rem;
	}
	.matched {
		margin: 0 0 0.5rem;
		font-size: 12.5px;
		color: var(--ink-soft);
	}
	/* Fades and arrows at the row's ends. */
	.suggest::before,
	.suggest::after {
		content: '';
		position: absolute;
		top: 2.1rem;
		bottom: 0.6rem;
		width: 3rem;
		pointer-events: none;
		transition: opacity 0.2s;
	}
	.suggest::before {
		left: 0;
		background: linear-gradient(90deg, #fff 30%, rgba(255, 255, 255, 0));
	}
	.suggest::after {
		right: 0;
		background: linear-gradient(270deg, #fff 30%, rgba(255, 255, 255, 0));
	}
	.suggest.at-start::before,
	.suggest.at-end::after,
	.suggest:not(:has(.chips))::before,
	.suggest:not(:has(.chips))::after {
		opacity: 0;
	}
	.page {
		position: absolute;
		z-index: 1;
		top: calc(50% + 0.75rem);
		width: 32px;
		height: 32px;
		margin-top: -16px;
		border: 1px solid var(--accent);
		border-radius: 50%;
		background: #fff;
		color: var(--accent-dark);
		font-size: 20px;
		font-weight: 700;
		line-height: 1;
		cursor: pointer;
		box-shadow: 0 1px 3px rgba(16, 24, 32, 0.15);
	}
	.page.prev {
		left: 0.4rem;
	}
	.page.next {
		right: 0.4rem;
	}
	.done {
		margin: 0;
		padding: 0.2rem 1rem 0.8rem;
		font-size: 13.5px;
		color: var(--ink-soft);
	}

	.ask {
		display: flex;
		gap: 0.5rem;
		padding: 0.6rem 1rem 0.8rem;
		background: #fff;
	}
	.ask input {
		flex: 1;
		min-width: 0;
		height: 40px;
		padding: 0 1rem;
		border: 1px solid #d5dcdf;
		border-radius: 999px;
		background: #f7f9fa;
		font: inherit;
	}
	.ask button {
		height: 40px;
		padding: 0 1.3rem;
		border: 0;
		border-radius: 999px;
		background: var(--accent);
		color: #fff;
		font-family: var(--display);
		font-size: 16px;
		font-weight: 700;
		cursor: pointer;
	}
	.ask button:disabled {
		opacity: 0.4;
		cursor: default;
	}
</style>
