<script lang="ts">
	import { offices } from '#lib/api.ts';
	import { program } from '#lib/program.svelte.ts';
	import { PROGRAMS } from '#lib/programs.ts';
	import type { OfficeSummary, OfficesResponse } from '#lib/types.ts';

	let data = $state<OfficesResponse | null>(null);
	let error = $state('');
	let active = $state('All offices');

	// The dashboards' office colours on ebot.vote; the picked tab fills with its office's colour.
	const OFFICE_COLOR: Record<string, string> = {
		'All offices': '#2b3a4a',
		Northside: '#2f63b8',
		Eastgate: '#b5532a',
		Harbor: '#6b4aa8'
	};
	const colorOf = (o: string) => OFFICE_COLOR[o] ?? '#2b3a4a';

	// ?office=Northside opens on that office's tab (the voice agent on ebot.vote links here).
	const asked = new URLSearchParams(location.search).get('office')?.toLowerCase();

	offices()
		.then((d) => {
			data = d;
			const match = d.offices.find((o: OfficeSummary) => o.office.toLowerCase() === asked);
			if (match) active = match.office;
		})
		.catch((e) => (error = e instanceof Error ? e.message : String(e)));

	let current: OfficeSummary | undefined = $derived(data?.offices.find((o: OfficeSummary) => o.office === active));
	const info = $derived(PROGRAMS[program.key]);

	function num(v: number | null | undefined, digits = 0): string {
		if (v === null || v === undefined) return 'n/a';
		return v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
	}
	function signed(v: number | null | undefined): string {
		if (v === null || v === undefined) return 'n/a';
		return `${v > 0 ? '+' : ''}${num(v)}`;
	}
	function onKey(e: KeyboardEvent, names: string[]) {
		const i = names.indexOf(active);
		const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
		if (next === null) return;
		e.preventDefault();
		active = names[(next + names.length) % names.length];
		document.getElementById(`tab-${active}`)?.focus();
	}
</script>

<svelte:head><title>Offices: Program data assistant</title></svelte:head>

{#if error}
	<p class="panel pad">Couldn't load the office data: {error}</p>
{:else if data}
	{@const names = data.offices.map((o) => o.office)}
	<div class="otabs" role="tablist" aria-label="Office" tabindex="-1" onkeydown={(e) => onKey(e, names)}>
		{#each names as name (name)}
			<button
				type="button"
				role="tab"
				id={`tab-${name}`}
				style:--office={colorOf(name)}
				aria-selected={active === name}
				aria-controls="office-panel"
				tabindex={active === name ? 0 : -1}
				onclick={() => (active = name)}>{name}</button
			>
		{/each}
	</div>

	{#if current}
		{@const p = current.pace}
		{@const r = current.registration}
		<div class="dash" id="office-panel" role="tabpanel" tabindex="0" aria-labelledby={`tab-${active}`} style:--office={colorOf(active)}>
			<div class="dash-h">
				<p class="label kind">{info.label}</p>
				<h2>{active === 'All offices' ? info.name : `${info.name}, ${active}`}</h2>
				<p class="sub">Straight from the program's metric views, no model involved. Data through {data.as_of}.</p>
			</div>

			{#if program.key === 'canvass'}
				<div class="cards">
					<div class="primary">
						<span>Doors to date</span><b>{num(p.doors_to_date)}</b><em>of {num(p.goal_to_date)} due by now</em>
					</div>
					<div><span>Goal through Election Day</span><b>{num(p.goal_total)}</b><em>doors</em></div>
					<div><span>Projected by Election Day</span><b>{num(p.projected_total)}</b><em>{num(p.projected_pct_of_goal, 1)}% of goal</em></div>
					<div class:good={(p.projected_vs_goal ?? 0) >= 0} class:bad={(p.projected_vs_goal ?? 0) < 0}>
						<span>Projected vs goal</span><b>{signed(p.projected_vs_goal)}</b><em>doors</em>
					</div>
				</div>
				<div class="panels">
					<section class="dpanel">
						<header><h3>Staffing</h3><span>last 7 days</span></header>
						<dl>
							<dt>Shifts per day</dt><dd>{num(p.avg_shifts_per_day_last_7d, 1)}</dd>
							<dt>Extra shifts per day needed</dt><dd class:bad={(p.extra_shifts_per_day_needed ?? 0) > 0}>{num(p.extra_shifts_per_day_needed, 1)}</dd>
							<dt>Cost per door to date</dt><dd>${num(current.cost_per_door, 2)}</dd>
						</dl>
					</section>
					<section class="dpanel">
						<header><h3>Contact rate</h3><span>by week</span></header>
						<table>
							<thead><tr><th scope="col">Week of</th><th scope="col" class="num">Contact rate</th></tr></thead>
							<tbody>
								{#each current.contact_rates as w (w.week_start)}
									<tr><td>{w.week_start}</td><td class="num">{num(w.contact_rate_pct, 1)}%</td></tr>
								{/each}
							</tbody>
						</table>
					</section>
					<section class="dpanel">
						<header><h3>Canvass flags</h3><span>this week</span></header>
						<dl>
							<dt>Flags</dt><dd>{num(current.qc_this_week.flags)}</dd>
							<dt>Flags per 100 shifts</dt><dd>{num(current.qc_this_week.flags_per_100_shifts, 1)}</dd>
						</dl>
					</section>
				</div>
			{:else}
				<div class="cards">
					<div class="primary">
						<span>Valid cards</span><b>{num(r.valid_cards)}</b><em>{num(r.duplicate_cards)} duplicates removed</em>
					</div>
					<div><span>Card goal</span><b>{num(r.card_goal)}</b><em>cards</em></div>
					<div
						class:good={(r.projected_valid_cards ?? 0) >= (r.card_goal ?? 0)}
						class:bad={(r.projected_valid_cards ?? 0) < (r.card_goal ?? 0)}
					>
						<span>Projected by the deadline</span><b>{num(r.projected_valid_cards)}</b><em>{signed((r.projected_valid_cards ?? 0) - (r.card_goal ?? 0))} vs goal</em>
					</div>
				</div>
				<div class="panels">
					<section class="dpanel">
						<header><h3>Cards per hour</h3><span>last 7 days</span></header>
						<dl>
							<dt>Cards per hour</dt><dd>{num(r.cards_per_hour_last_7d, 2)}</dd>
							<dt>Needed from here</dt>
							<dd class:bad={(r.cards_per_hour_last_7d ?? 0) < (r.cards_per_hour_needed ?? 0)}>{num(r.cards_per_hour_needed, 2)}</dd>
						</dl>
					</section>
				</div>
			{/if}
		</div>
	{/if}
{:else}
	<p class="pad">Loading.</p>
{/if}

<style>
	.pad {
		margin: 1rem;
	}
	/* The office bar: dark teal tabs with a stripe in each office's colour on top; the picked tab
	   fills with that colour. */
	.otabs {
		display: flex;
		background: var(--teal-dark);
	}
	.otabs button {
		flex: 1 1 0;
		min-width: 0;
		min-height: 44px;
		padding: 0 6px;
		border: 0;
		border-top: 6px solid var(--office);
		border-left: 1px solid rgba(255, 255, 255, 0.24);
		background: transparent;
		color: #fff;
		font-family: var(--display);
		font-size: 15px;
		font-weight: 700;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		cursor: pointer;
	}
	.otabs button:first-child {
		border-left: 0;
	}
	.otabs button[aria-selected='true'] {
		background: var(--office);
	}
	.otabs button:not([aria-selected='true']):hover {
		background: rgba(255, 255, 255, 0.08);
	}
	.otabs button:focus-visible {
		outline: 2px solid #fff;
		outline-offset: -3px;
	}

	.dash {
		display: grid;
		gap: 0.8rem;
		padding: 0.9rem 1rem 1.2rem;
		font-family: var(--display);
	}
	.dash:focus-visible {
		outline-offset: -2px;
	}
	.dash-h h2 {
		margin: 0;
		font-size: 30px;
		line-height: 1.1;
	}
	.kind {
		margin: 0 0 0.15rem;
		color: var(--accent);
	}
	.sub {
		margin: 0.2rem 0 0;
		font-family: var(--body);
		font-size: 13px;
		color: var(--ink-soft);
	}
	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(10.5rem, 100%), 1fr));
		gap: 0.5rem;
	}
	.cards > div {
		display: grid;
		align-content: start;
		gap: 0.1rem;
		min-width: 0;
		padding: 0.45rem 0.65rem;
		border: 1px solid var(--line);
		border-top: 4px solid var(--office);
		background: #fff;
	}
	.cards > div.primary {
		border: 2px solid var(--teal);
		border-top: 6px solid var(--office);
	}
	.cards span {
		font-size: 14px;
		color: var(--ink-soft);
	}
	.cards b {
		font-size: 28px;
		line-height: 1.05;
		font-variant-numeric: tabular-nums;
		color: var(--teal-dark);
	}
	.cards em {
		font-style: normal;
		font-size: 13px;
		color: var(--ink-soft);
	}
	.cards .good em,
	.cards .good b {
		color: var(--good);
	}
	.cards .bad em,
	.cards .bad b {
		color: var(--bad);
	}
	.panels {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(16rem, 100%), 1fr));
		gap: 0.6rem;
		align-items: start;
	}
	.dpanel {
		min-width: 0;
		background: #fff;
		border: 1px solid var(--line);
	}
	.dpanel header {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.2rem 0.8rem;
		padding: 0.45rem 0.7rem;
		border-bottom: 1px solid var(--line);
	}
	.dpanel h3 {
		margin: 0;
		font-size: 17px;
	}
	.dpanel header span {
		font-size: 13px;
		color: var(--ink-soft);
	}
	dl {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, auto);
		gap: 0.3rem 0.75rem;
		margin: 0;
		padding: 0.55rem 0.7rem;
		font-size: 15px;
	}
	dt {
		color: var(--ink-soft);
	}
	dd {
		margin: 0;
		text-align: right;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		color: var(--teal-dark);
	}
	dd.bad {
		color: var(--bad);
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 14.5px;
	}
	th,
	td {
		padding: 0.32rem 0.7rem;
		border-bottom: 1px solid var(--line);
		text-align: left;
	}
	th {
		font-size: 12px;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--teal-dark);
		background: var(--tint);
	}
	.num {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
</style>
