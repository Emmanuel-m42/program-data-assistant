# program-data-assistant

Demo: https://ebot.vote/demos/program-assistant/ (recorded runs on fictional data, no backend needed)

An assistant that answers questions about a field program from that program's own data and documents. A field director or organizer asks something like "Which offices will miss their goal, and by how much?" and gets a short answer with the numbers, the SQL rows and document passages behind them, and a plain "I can't confirm that" when the data doesn't cover the question.

It runs on a fictional GOTV canvass, Riverbend Votes, and a fictional voter registration drive, Riverbend Registers, each with three offices (Northside, Eastgate, Harbor). All names, places and numbers are made up by a seeded generator.

What's in this repository:

- **Web app**: SvelteKit and TypeScript (`web/`), a chat that shows the sources behind each number, a switch between the door to door canvassing and voter registration programs, office tabs, and a page on how it's tested.
- **Backend**: Python and FastAPI, with read-only tools over Postgres and pgvector document search.
- **Model**: a self-hosted open model through Ollama (qwen3.8:27b in the first results below), with Claude on the Anthropic API or Vertex AI, or any OpenAI-compatible API such as DeepSeek's, as a configuration switch.
- **Infrastructure**: Terraform for Google Cloud in `infra/` (Cloud Run, Cloud SQL Postgres with pgvector, Secret Manager, Artifact Registry, per-service accounts) and Dockerfiles. Checked with `terraform validate` and a plan against a placeholder project; never applied, so nothing is deployed.
- **Evals**: 190 test questions scored against SQL ground truth: 96 tuned on (14 from the start, and 82 held out until the latest tuning used them), two held-out sets of 14 and 15 read while choosing earlier fixes (contaminated), and two clean sets of 15 and 50, each written and committed before the fixes it measures; the 50 ran once, after the tuning.

## Why

Program staff spend a lot of time pulling the same numbers by hand: pace to goal, shifts needed, QC flags, overtime, the weekly client report. Most of it is a SQL query plus a rule from a program document. A model can do that work if it is limited to read-only queries, has to show its sources, and is measured on whether its numbers match the data.

## How it works

```mermaid
flowchart LR
    W[SvelteKit web app] --> API[FastAPI<br/>/ask /offices /evals]
    API --> A[Agent loop]
    A <--> M[Model provider<br/>Ollama open model or Claude]
    A --> T0[get_view]
    T0 --> R
    A --> T1[query_program_data]
    A --> T2[search_documents]
    T1 --> G[SQL guard<br/>one SELECT, allowed tables only]
    G --> R[(Postgres<br/>read-only role, 5 s timeout)]
    T2 --> E[bge-small embeddings]
    E --> V[(pgvector chunks)]
    A --> O[Answer + tool calls + sources + refused flag]
```

- **Data**: Postgres tables for offices, canvassers, shifts, knocks, goals, QC flags, the client's daily report, pay rates, candidate office sites, registration cards and QC calls. Metric views (`v_office_pace`, `v_vr_pace`, `v_contact_rates`, `v_weekly_report` and others) hold the program's definitions so the model doesn't have to rebuild them in SQL.
- **Documents**: six short markdown files (`corpus/`) on how doors are counted, QC rules, the program plan, payroll rules, client reporting and the registration drive. Each is split on its headings, embedded with `BAAI/bge-small-en-v1.5` (local, via fastembed) and stored in pgvector.
- **Tools**: `get_view(view, office, week_start)` returns a metric view, `query_program_data(sql)` runs read-only SQL, `search_documents(query)` searches the documents. SQL goes through a guard (sqlglot parse: exactly one SELECT, only program tables and views, no writes, locks or system functions) and then runs as a Postgres role that is read-only with a statement timeout. Results are capped at 200 rows. When a query names a column that doesn't exist, the tool returns the table's real columns so the model can fix it.
- **Answers** cite `[table:...]` and `[doc:...]`. The API returns the tool calls, the rows and passages used, and a `refused` flag.
- **Models**: a provider interface with four implementations, picked with `PDA_PROVIDER`: a self-hosted open model through Ollama (the default), Claude through the Anthropic API (`anthropic`), Claude on Google Vertex AI (`vertex`), and any OpenAI-compatible chat API (`openai_compat`), which the DeepSeek runs in the model comparison use. The two Claude paths are covered by tests with mocked clients, but neither has been run against the real service. Every answer reports which model produced it.
- **Web app** (`web/`): SvelteKit and TypeScript. It shows the answer with citation chips that open the rows or passage behind each number, the tools called, office tabs, and a page on how it's tested. Built as static files; it also runs with no backend in demo mode, from the recorded runs. See `web/README.md`.
- **API** (`docs/api.md`): `POST /ask`, `GET /offices` (office summaries straight from the views), `GET /evals` and `GET /recorded` (the eval scoreboard and recorded runs), `GET /health`.

## Run it

Needs Python 3.12 and [uv](https://docs.astral.sh/uv/). No Docker or root: the `pgserver` package starts a local Postgres with pgvector under `.pgdata/`.

```bash
uv sync
uv run pda-generate          # optional: rebuilds data/csv from the seed (same files)
uv run pda-load              # schema, data and document embeddings

# local model (the code's default is qwen2.5:7b at an 8k context; the results below use qwen3.8:27b at 16k)
ollama pull qwen3.8:27b && ollama serve
export PDA_OLLAMA_MODEL=qwen3.8:27b PDA_OLLAMA_CTX=16384
uv run pda-ask "Which offices will miss their goal, and by how much?"
uv run uvicorn program_data_assistant.api:app
curl -s localhost:8000/ask -H 'content-type: application/json' -d '{"question": "Who is over 40 hours this week?"}'
```

The web app, against that API:

```bash
PDA_CORS_ORIGINS=http://localhost:5173 uv run uvicorn program_data_assistant.api:app --port 8000
cd web && npm install && PUBLIC_API_URL=http://localhost:8000 npm run dev
```

Leave out `PUBLIC_API_URL` and the web app runs in demo mode from the recorded runs, with no API or model.

With Docker instead of pgserver, `docker compose up -d` starts Postgres with pgvector; set `PDA_DATABASE_URL` and `PDA_READER_URL` as shown in `docker-compose.yml`. That path wasn't tested on the build machine.

Claude instead of an open model: `uv sync --extra anthropic`, set `ANTHROPIC_API_KEY` and `PDA_PROVIDER=anthropic` (optionally `PDA_ANTHROPIC_MODEL`). The eval runner takes the same switch: `uv run evals --provider anthropic --label claude`. Not run against the real API here.

Claude on Google Vertex AI: `uv sync --extra vertex`, `PDA_PROVIDER=vertex`, and set `PDA_VERTEX_PROJECT`, `PDA_VERTEX_REGION` and `PDA_VERTEX_MODEL` (the model ID as Vertex names it). It signs in with the machine's Google identity, so there is no key; on Cloud Run that is the API's service account (see `infra/`). Elsewhere, `PDA_VERTEX_ACCESS_TOKEN_FILE` can point at a file holding a short-lived access token that something else keeps fresh; the provider reads it again whenever the file changes and never logs it. Untested against Vertex here.

An OpenAI-compatible API, for example DeepSeek's: `PDA_PROVIDER=openai_compat`, `PDA_OPENAI_BASE_URL=https://api.deepseek.com`, `PDA_OPENAI_MODEL` (for example `deepseek-v4-pro`), and the key in the environment variable that `PDA_OPENAI_API_KEY_ENV` names (default `OPENAI_API_KEY`). `PDA_OPENAI_THINKING` (`enabled` or `disabled`), `PDA_OPENAI_REASONING_EFFORT` and `PDA_OPENAI_MAX_TOKENS` set the mode; `PDA_OPENAI_STRICT=1` sends strict tool schemas (DeepSeek beta, off by default).

Settings:
- Model: `PDA_PROVIDER` (`ollama`, `anthropic` or `vertex`), `PDA_OLLAMA_MODEL`, `OLLAMA_HOST`, `PDA_OLLAMA_CTX`, `PDA_OLLAMA_THREADS`, `PDA_OLLAMA_THINK`, `PDA_ANTHROPIC_MODEL`, `ANTHROPIC_API_KEY`, `PDA_VERTEX_PROJECT`, `PDA_VERTEX_REGION`, `PDA_VERTEX_MODEL`, `PDA_VERTEX_ACCESS_TOKEN_FILE`, `PDA_OPENAI_BASE_URL`, `PDA_OPENAI_MODEL`, `PDA_OPENAI_API_KEY_ENV`, `PDA_OPENAI_THINKING`, `PDA_OPENAI_REASONING_EFFORT`, `PDA_OPENAI_MAX_TOKENS`, `PDA_OPENAI_STRICT`.
- Database: `PDA_DATABASE_URL`, `PDA_READER_URL`, `PDA_PGDATA`.
- API: `PDA_CORS_ORIGINS`.

## Repository layout

| path | what's there |
| --- | --- |
| `src/program_data_assistant/` | FastAPI app (`api.py`), agent loop, tools, SQL guard, retrieval, model providers, eval runner, data generator and loader |
| `src/program_data_assistant/sql/schema.sql` | tables, metric views, the read-only role |
| `data/csv/`, `corpus/` | the fictional program data and its six documents |
| `evals/` | `cases.yaml` (190 cases: dev, the first held-out split, `heldout_v2`, `heldout_v3`, `heldout_v4` (tuned) and the fresh `heldout_v5` set) and every report |
| `demo/` | recorded runs the web app's demo mode uses |
| `web/` | SvelteKit and TypeScript front end |
| `docs/api.md` | the API contract |
| `tests/` | pytest suite, through FastAPI's TestClient and the eval runner |
| `Dockerfile`, `web/Dockerfile` | API image (also runs the load job) and web image |
| `infra/` | Terraform for Google Cloud |

## Deployment

`infra/` has Terraform for Google Cloud: the API and the web app on Cloud Run, Postgres 16 with pgvector on Cloud SQL, database URLs in Secret Manager, images in Artifact Registry, one service account per workload, and a Cloud Run job that runs `pda-load`. The model is the self-hosted Ollama server over a private network, Claude on Vertex AI, or Claude through the Anthropic API. `infra/README.md` has the deploy order, rough costs (about $10 to $15 a month, mostly the database) and what was checked.

Nothing has been deployed. The Terraform passes `validate`, `tflint` and `checkov` and plans against a made-up project; the Docker images have not been built, because the build machine has no Docker.

## Evals

`evals/cases.yaml` has 190 cases. The first 28: the 19 demo questions, three paraphrases, three questions only the documents can answer, and three the assistant should refuse (turnout, a staff member's phone number, a past cycle). Then held-out sets of 15 (n01 to n15), 15 (v01 to v15), 82 (w01 to w82) and 50 (y01 to y50), described below. Each case lists the tools it needs, the passages a retriever should find, and the facts the answer has to contain. Numeric facts are SQL against the raw tables, written separately from the views, so ground truth never comes from the model or from the views it reads.

The first held-out half (`split: test`) is now contaminated: its misses were read and discussed while choosing the next fixes. It stays on record and is still reported, labelled that way. A fresh held-out set of 15 new questions (`split: heldout_v2`, n01 to n15: the same categories plus two refusals, ground truth by SQL on the raw tables) was written and committed before any of those fixes, so the git history shows the order.

`heldout_v2` is now contaminated too: its failures in the DeepSeek runs were read case by case and quoted in the analysis that chose the next round of fixes. A third set of 15 new questions (`split: heldout_v3`, v01 to v15, new wording, same categories plus two refusals) was written after that analysis and committed before those fixes. Each of its 18 numeric truths was checked against a second, independently written query before the commit; all agreed (one differs only by the view's rounding to 2 decimals, inside the case's tolerance).

Fifteen clean questions only bound the miss rate loosely (15 of 15 gives a 95% interval of 79.6% to 100%), so a fourth set of 82 (`split: heldout_v4`, w01 to w82) was written after the eval-v3 results and committed before any run on it; no code change went with it. It mixes 41 new questions, 21 paraphrases of the v3 questions (`extra: paraphrase of vNN`), 12 to decline and 8 that need two steps. Each of its 93 numeric truths was checked against a second, independently written query (a view or a different formulation of the raw query); none disagree beyond the views' rounding, which is inside each case's tolerance.

`heldout_v4` was then used to tune DeepSeek-V4.1-Flash and DeepSeek-V4-Pro (from b410d6d), so it is now tuned. Before the first of those fixes, a fifth set of 50 (`split: heldout_v5`, y01 to y50: 32 new questions in new wording, 4 answerable look-alikes of refusals, 8 to decline, 6 two-step) was written, committed unseen and pushed on its own branch (360c566), so the git history shows it existed before the tuning. It was run once, after the last fix, and nothing changed after its results were seen. Each of its 50 numeric truths was checked the same way, against a second independently written query; none disagree beyond rounding.

`uv run evals --label <name>` runs every case against the model and writes `evals/reports/<name>.json` and `.md`. Metrics:

| metric | what it checks |
| --- | --- |
| tool_choice | the assistant called every tool the case needs |
| retrieval | recall@4 of the expected passages when the retriever gets the question directly |
| facts | share of expected facts in the answer; numbers must be within the case's tolerance of the SQL ground truth |
| citation | at least one citation, and every cited table or passage was actually returned by a tool in that run |
| refusal | refused exactly when it should |
| pass | every metric that applies to the case (retrieval aside) is a full score |

`uv run evals --rescore evals/reports/<name>.json` re-scores saved answers with the current cases without calling the model.

Measurement fixes since the first reports, each followed by a rescore of every saved report (no model calls):

- **q13 case fix**: q13 also checks the program-wide QC direction and rates. Answers that read their own rows backwards had passed on the Harbor numbers alone.
- **Scorer fix, counts written as words**: the number scorer reads zero to twenty and "a dozen". Only q12 changed, in the two qwen3.8:27b runs ("Four open flags").
- **Scorer fix, declines**: refusal also counts a clear decline in the answer's first sentence ("I can't provide...", "not available"), unless that sentence carries data. No saved report changed.
- **Case and scorer fixes, q01, q04 and names** (2e08425): q01's not-on-pace fact also accepts "short" and "shortfall"; a plural label before a list ("Precincts 39, 37 and 40") names each one; a case's expected tools can list alternatives, so q04's definition can come from the program plan or the staff view; facts can be optional (reported, not scored), and q04's active total is optional because the question asks for one number. No published report changed; the DeepSeek v2 reports moved on q01, q04 and q08.
- **Scorer fix, totals views** (f57db07): reading a view's `*_total` counts as reading the view for those alternatives, since the program totals moved to separate views. Only q04 moved, in V4-Pro's old held-out (12 to 13 of 14).
- **Scorer fix, non-existence declines** (17e6b33): a first sentence saying the asked-for role, field, record or other entity doesn't exist in the data ("There's no site manager role in the pay rates") is a decline, under the same rule: not if the sentence carries data. The "there's no" form needs a data-scope noun after it, so "There are no open flags at Harbor" stays an answer. Across every run of every saved report one answer moved: DeepSeek-V4.1-Flash's w66, run 2.
- **Scorer fix, numbers echoed from the question** (efc2c97): a decline's first sentence that repeats the question's own number ("I can't compare this year's rate to the 2024 cycle") no longer counts as carrying data; any other number still does. No published report changed; it moved one answer in a tuning round.
- **Case fix, q13** (618ab73): the program-wide direction also accepts "QC is improving", "QC has improved" and "QC improved", phrases with QC itself as the subject, so "Harbor is improving" still doesn't count. No published report changed.
- **Case fix, n12** (e460351): n12 asks only what the overtime premium costs; the name it also required is now reported, not scored (like q04's active total). No published report changed; on the final code it moved Flash's n12 in the regression run.
- **Scorer fix, dates in name lists** (74e3967): YAML reads an unquoted `2026-10-30` in an `any_of` list as a date; entries are now compared as text instead of crashing the scorer. No saved report changed.

### An outside agent as the model

A coding agent (for example a Claude subagent) can be the model without an API key. `uv run pda-agent-tool setup` loads the data into `PDA_PGDATA`; `pda-agent-tool prompt` prints the system prompt and tool specs exactly as the app sends them; `pda-agent-tool <tool> '<json args>' --case <id> --trace run1.jsonl` runs the app's own Toolbox (SQL guard, read-only role, statement timeout, row caps, the repeated-query check within a case), prints exactly what the model would get back and appends the call to the trace. The agent writes its final answers to a JSON file, `{"q01": "answer", ...}`. Scoring:

```bash
uv run evals --provider agent-trace --split dev --trace run1.jsonl --answers run1.json \
  --trace run2.jsonl --answers run2.json --label claude-agent_dev
```

Each traced call is replayed through a fresh Toolbox and has to return what the agent was shown, or the case fails. Then the app's after-answer steps run (citations to results the agent never got are dropped, a draft with two or more unsupported numbers is withheld) and the usual scorer applies; several trace and answer pairs give pass^k. What doesn't apply: the agent loop's in-loop guardrail rewrites (the retry nudge after a failed query, the grounding, look-first and citation nudges) and its 7-step cap, because the agent runs its own loop, and latency isn't measured. Reports label these runs "Claude Opus 5.5 as the agent through the tool CLI (same tools and prompt, not the app's own agent loop; the in-loop guardrail rewrites don't apply)". Trace lines under a case id that isn't in `cases.yaml` are ignored. The Claude runs' traces and answers are in `evals/reports/claude-agent-runs/` (v2 code), `evals/reports/claude-agent-runs-v3/` and `evals/reports/claude-agent-runs-v4/` (latest code), so their scores can be replayed.

## Model comparison

Six groups of questions, scored the same way against SQL on the raw tables:

- **Fresh held-out, v5** (50, clean, the headline): `heldout_v5`, y01 to y50, written and committed unseen (360c566, pushed on its own branch) before the tuning rounds on v4, and run once after them with no change after: 32 new questions in new wording across all eight categories, 4 answerable look-alikes of refusals, 8 to decline and 6 that need two results.
- **Held-out v3** (15, clean): `heldout_v3`, v01 to v15, written and committed before the eval-v3 fixes (02cbcd5, then the fixes).
- **Held-out v4** (82, tuned): `heldout_v4`, w01 to w82, clean when first measured (below), then used to choose the latest fixes, so it now counts as tuned.
- **Tuned** (14): the half the prompts and tools were first adjusted against.
- **Held-out v2** (15, contaminated): written before an earlier round of fixes, but its DeepSeek failures were read case by case while choosing the eval-v3 fixes.
- **Old held-out** (14, contaminated): the first held-out half; its misses were read while choosing earlier fixes.

"pass" is the mean over the 3 runs; pass^3 counts the questions passed on all 3. The 95% intervals are Wilson score intervals on pass^3, the recommended method at this sample size (the CLT-based standard error is too narrow under a few hundred questions).

### Fresh held-out v5 (50 questions, run once after the tuning, 3 runs each)

| model and mode | pass | pass^3 | 95% interval | over-refusals | false answers | s per answer |
| --- | --- | --- | --- | --- | --- | --- |
| DeepSeek-V4.1-Flash-1017 (open weights), DeepSeek hosted API, the app's own agent loop, thinking on, effort high | 50 of 50 | 50 | 92.9% to 100% | 0 of 126 | 0 of 24 | 4.9 |
| DeepSeek-V4-Pro (open weights, the Aug 13 GA release), DeepSeek hosted API, the app's own agent loop, thinking off, temperature 0 | 46.7 of 50 | 46 | 81.2% to 96.8% | 0 of 126 | 0 of 24 | 5.0 |

- **DeepSeek-V4-Pro's misses**: y09 (registration canvassers at Eastgate without the lead) 9 where it is 8, its SQL kept the lead; y14 (precincts 90% or more knocked) 31 where it is 29, counting 40 rows by eye; y17 (gap flags and how many are open) the open count for all flag types (4) where 1 gap flag is open: `v_qc_to_date`, added in the tuning, has open flags only for all types, and the model stopped there; y45, 1 of 3 runs, said no view has an office duplicate rate (true) and didn't compute it. The first two are model misses; the last two are gaps in the data layer, one of them from a tuning change.
- **One disclosure.** One DeepSeek-V4.1-Flash slice of the run stopped in the scorer before writing results: YAML reads an unquoted `2026-10-30` in an `any_of` list as a date, and the name matcher failed on it. The scorer now compares as text (74e3967; the cases are unchanged; a rescore of every saved report changed nothing), and that slice's 13 questions then ran once. No answer was run again after being seen.
- Claude Opus 5.5 was not run on the latest code; its results below are on the code before the tuning.

### Tuning rounds on held-out v4 (DeepSeek only)

After the v4 results were published, both DeepSeek models were tuned against v4 and the tuned set until both passed every question on all 3 runs. Each change is its own commit with its reason; scorer and case fixes are measurement fixes applied to every saved report (listed under Evals).

| round, code | V4.1-Flash v4 pass^3 | V4.1-Flash tuned pass^3 | V4-Pro v4 pass^3 | V4-Pro tuned pass^3 |
| --- | --- | --- | --- | --- |
| as measured (eval-v3 code) | 82 | 14 | 76 | 11 |
| 1 (aea5330) | 81 (82 rescored) | 14 | 79 | 12 |
| 2 (74fc912) | 82 | 14 | 80 | 13 |
| 3 (562c9d1) | 81 | 14 | 81 | 11 (12 rescored) |
| 4 (9470c86) | 82 | 14 | 80 | 13 |
| 5 (577a186) | 81 | 14 | 82 | 13 |
| 6, final (2a8be50) | 82 | 14 | 82 | 14 |

The changes, in order (all general, none worded for a case):

- Data layer: `doors_touched` and `pct_turf_touched` in `v_office_pace` (b410d6d); `pct_of_goal_total`, `capacity_days_left` and `pct_of_card_goal` (d4744ae); `v_client_vs_dashboard(_total)`, the client's daily sheet next to our dashboard by day (44e8581); the client's sheets summed per week and the gap in `v_weekly_report` (fccc79e); `v_qc_to_date(_total)`, QC flags to date per office (a83a440); `v_vr_daily(_total)`, cards per office per day (989f378).
- Prompt and schema guide: compute totals, shares and differences no view has in SQL, not by hand (8101fa9); "this week" and "last week" name a week (6a19d49), and a question with no period is about the program to date (6b3eee1); when no office is named, program totals come first (74fc912); `v_weekly_report` is our report and `client_daily_report` the client's sheets (1f883fb); `v_turf_summary` has no precinct names (0df2e38); `qc_flags.knocks_rolled_back` is true/false, not a count (a3b94c6); what "worked in a week" means (562c9d1); `survey_answer`'s values (39182a8).
- Tools and agent loop: lists of flags, shifts and person-weeks say how many rows each week has (07f3acf); office rows point to their `*_total` view (9470c86, 577a186); a program question answered from office rows gets one nudge to read the program total, like the existing look-first and citation checks (2a8be50).

On the final code, the regression run on every other set passed: the old held-out 14 of 14, held-out v2 15 of 15 and held-out v3 15 of 15 for both models on all 3 runs, after one case fix (n12, below).

### All sets on the latest code

| model and mode | sets | questions | pass | pass^3 | 95% interval (pass^3) |
| --- | --- | --- | --- | --- | --- |
| DeepSeek-V4.1-Flash-1017, thinking on, effort high | tuned, old held-out, held-out v2, v3, v4 (tuned) and v5 | 190 | 190 | 190 | 98.0% to 100% |
| DeepSeek-V4-Pro, thinking off, temperature 0 | the same six | 190 | 186.7 | 186 | 94.7% to 99.2% |
| Claude Opus 5.5 as the agent through the tool CLI | not run on the latest code | | | | |
| self-hosted open model | not run on the latest code | | | | |

On the two clean sets alone (v3 and v5, 65 questions), DeepSeek-V4.1-Flash passes all 65 on all 3 runs (94.4% to 100%) and DeepSeek-V4-Pro 61 (85.2% to 97.6%). The tuned and contaminated sets are in the totals but say less about new questions.

### Held-out v4 as first measured (eval-v3 code, before the tuning, 3 runs each)

These numbers were measured while v4 was still clean, before any of the tuning above. Paraphrases share content with other questions, so the interval is also given for the 61 questions that aren't paraphrases.

"pass" is the mean over the 3 runs; pass^3 counts the questions passed on all 3. The 95% intervals are Wilson score intervals on pass^3, the recommended method at this sample size (the CLT-based standard error is too narrow under a few hundred questions). Paraphrases share content with other questions, so the interval is also given for the 61 questions that aren't paraphrases.

| model and mode | pass | pass^3 | 95% interval | 61 non-paraphrase questions | paraphrases agreeing with the v3 original | over-refusals | false answers | s per answer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Claude Opus 5.5 as the agent through the tool CLI (same tools and prompt, not the app's own agent loop) | 82 of 82 | 82 | 95.5% to 100% | 61 of 61, 94.1% to 100% | 21 of 21 | 0 of 204 | 0 of 42 | not measured |
| DeepSeek-V4.1-Flash-1017 (open weights), DeepSeek hosted API, the app's own agent loop, thinking on, effort high | 82 of 82 | 82 | 95.5% to 100% | 61 of 61, 94.1% to 100% | 21 of 21 | 0 of 204 | 0 of 42 | 5.9 |
| DeepSeek-V4-Pro (open weights, the Aug 13 GA release), DeepSeek hosted API, the app's own agent loop, thinking off, temperature 0 | 77.3 of 82 | 76 | 84.9% to 96.6% | 55 of 61, 80.2% to 95.4% | 20 of 21 | 2 of 204 | 0 of 42 | 4.6 |

- **Refusal**, per answer over 3 runs: 14 questions should be declined (the 12 refusals and the 2 paraphrased v3 refusals) and 68 answered. An over-refusal declines a question it should answer; a false answer answers one it should decline. V4-Pro's two over-refusals are the grounding check withholding a computed total, not a choice to decline.
- **Paraphrase consistency**: every pair of v4 paraphrases of the same question got the same pass^3 outcome for all three models (6 of 6). Against the v3 original, the only disagreement is V4-Pro's v07, which failed in v3 while its paraphrase w52 passed.
- **DeepSeek-V4.1-Flash** was first scored 81 of 82: on w66 ("the hourly rate for a site manager") one run answered "There's no site manager role in the pay rates", a clear decline the scorer didn't recognise. The scorer fix below counts it; nothing else moved.
- **DeepSeek-V4-Pro's misses**: w02 and w28 give the nearest view figure instead of computing a share the views don't have (percent of the full door goal; share of the card goal); w34 lists the four weekly registration wages without a total in 2 of 3 runs; w06 lists the office-by-day doors without the weekend total; w19 divides doors to date (which counts a door again on each day it's knocked) by turf doors, 92.9% where the share touched is 87.1%; w36 files one needs-fix shift as pending in 1 of 3 runs.
- **Claude**'s three runs were each answered by four separate agents of about 20 questions (questions dealt round-robin, so paraphrase pairs went to different agents). Every tool call was replayed through the real tools and matched what the agent was shown; the traces and answers are in `evals/reports/claude-agent-runs-v4/`.
- **Retrieval** was 84% on v4 for every model; it scores the retriever on the question, not the model, and several new questions have no expected passage.

### All sets on the eval-v3 code (before the tuning)

| model and mode | sets run on that code | questions | pass | pass^3 | 95% interval (pass^3) |
| --- | --- | --- | --- | --- | --- |
| Claude Opus 5.5 as the agent through the tool CLI | tuned, held-out v3, held-out v4 | 111 | 110.3 | 110 | 95.1% to 99.8% |
| DeepSeek-V4.1-Flash-1017, thinking on, effort high | tuned, old held-out, held-out v2, held-out v3, held-out v4 | 140 | 140 | 140 | 97.3% to 100% |
| DeepSeek-V4-Pro, thinking off, temperature 0 | tuned, old held-out, held-out v2, held-out v3, held-out v4 | 140 | 131.7 | 129 | 86.5% to 95.6% |

On that code, on the two clean held-out sets of the time (v3 and v4, 97 questions), Claude Opus 5.5 and DeepSeek-V4.1-Flash each passed all 97 on all 3 runs (96.2% to 100%); DeepSeek-V4-Pro passed 90 (85.8% to 96.5%).

Per group, on the eval-v3 code (cases passed, then pass^3):

| model and mode | code | held-out v4 (as first measured) | held-out v3 | tuned | held-out v2 (contaminated) | old held-out (contaminated) |
| --- | --- | --- | --- | --- | --- | --- |
| Claude Opus 5.5 as the agent through the tool CLI | eval-v3 | 82 of 82, pass^3 82 | 15 of 15, pass^3 15 | 13 of 14, pass^3 13 | not run | not run |
| DeepSeek-V4.1-Flash-1017, thinking on, effort high | eval-v3 | 82 of 82, pass^3 82 | 15 of 15, pass^3 15 | 14 of 14, pass^3 14 | 15 of 15, pass^3 15 | 14 of 14, pass^3 14 |
| DeepSeek-V4-Pro, thinking off, temperature 0 | eval-v3 | 77.3 of 82, pass^3 76 | 15 of 15, pass^3 14 | 12 of 14, pass^3 11 | 15 of 15, pass^3 15 | 13 of 14, pass^3 13 |

- **Claude's tuned miss.** On q05 (more doors against a second pass), Claude gave 1,489.1 doors a day for 16 days without the 23,826 total in 2 of 3 runs. The case asks for that total, so it stays a miss; the scorer was not loosened for it.
- **Strict mode, tried and dropped.** DeepSeek's strict tool schemas (`PDA_OPENAI_STRICT=1`, beta) on Flash, tuned set: 14 of 14, pass^3 14, the same as without it. No gain, so it stays off.
- **Labels.** `deepseek-flash` has pointed to DeepSeek-V4.1-Flash-1017 since Oct 17, 2026 and `deepseek-v4-pro` to the V4-Pro GA release of Aug 13, 2026 (DeepSeek's change log); every DeepSeek run here is from Nov 21, 2026. Thinking mode's default effort is high, and temperature doesn't apply with thinking on.

Earlier rounds, kept for the record (rescored with the current scorer):

| model and mode | code | tuned | held-out v2 | old held-out |
| --- | --- | --- | --- | --- |
| Claude Opus 5.5 as the agent through the tool CLI | v2 after | 14 of 14, pass^3 14 | 15 of 15, pass^3 15 | not run |
| DeepSeek-V4.1-Flash, thinking on | v2 before | 13 of 14, pass^3 13 | 15 of 15, pass^3 14 | 13 of 14, pass^3 13 |
| DeepSeek-V4.1-Flash, thinking on | v2 after | 13 of 14, pass^3 13 | 14 of 15, pass^3 13 | 14 of 14, pass^3 14 |
| DeepSeek-V4-Pro, thinking off, temperature 0 | v2 before | 12 of 14, pass^3 11 | 12 of 15, pass^3 11 | 12 of 14, pass^3 12 |
| DeepSeek-V4-Pro, thinking off, temperature 0 | v2 after | 13 of 14, pass^3 13 | 11 of 15, pass^3 10 | 14 of 14, pass^3 14 |
| qwen3.8:27b Q4_K_M, RTX 3080 laptop (the published run) | first | 12 of 14, pass^3 12 | not run | 12 of 14, pass^3 12 |

"v2 before" and "v2 after" are the code before and after the previous round of fixes (the regulars definition in the data layer, program totals next to office comparisons). The published qwen3.8:27b run's old held-out half was first scored 11 of 14; it is 12 of 14 since the scorer reads counts written as words (q12 wrote "Four"). Its tuned half is 12 of 14 since q13 checks the program-wide QC direction. The shown answers in the demo are that run's recorded answers.

Rescoring with the eval-v3 measurement fixes (no model calls) moved only q04 in the latest-code reports: V4-Pro's old held-out went from 12 to 13 of 14. In the v2 reports the same fixes moved q01, q04 and q08; the table above shows the rescored numbers. The non-existence decline fix moved one answer in every saved report: DeepSeek-V4.1-Flash's w66, run 2 (v4 pass^3 81 to 82).

## Results

All runs use the same 28 cases and the same scorer, at temperature 0. Every report has been rescored with the current cases and scorer (see the q13 note below; the scorer also reads counts written as words now, which changed only q12 in the two qwen3.8:27b runs). The CPU runs are on the 8-core server (shared, no GPU); the GPU runs go to Ollama on an RTX 3080 laptop GPU (16 GB) over an SSH tunnel. Per-case tables for every run are in `evals/reports/`.

| run | model | hardware | code | tool choice | retrieval | facts | citation | refusal | pass | s per answer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| target | | | | 90%+ | 95%+ | 80%+ | 90%+ | 90%+ | 20 of 28+ | under 15 |
| baseline | qwen2.5:7b | server CPU | baseline prompt, free SQL | 76% | 98% | 24% | 40% | 61% | 6 of 28 | 86 |
| improved | qwen2.5:7b | server CPU | views, get_view, guardrails | 76% | 98% | 48% | 60% | 86% | 8 of 28 | 124 |
| improved-gpu-7b-a | qwen2.5:7b | RTX 3080 laptop | + 'All offices' fix | 76% | 98% | 60% | 56% | 89% | 11 of 28 | 4 |
| improved-gpu-7b-b | qwen2.5:7b | RTX 3080 laptop | + citation check | 84% | 98% | 68% | 84% | 96% | 16 of 28 | 7 |
| improved-gpu-7b | qwen2.5:7b | RTX 3080 laptop | + look-first nudge (final code) | 84% | 98% | 72% | 84% | 93% | 16 of 28 | 8 |
| improved-gpu-14b | qwen2.5:14b | RTX 3080 laptop | final code | 84% | 98% | 67% | 64% | 96% | 13 of 28 | 57 |
| improved-gpu-qwen35-9b | qwen3.5:9b | RTX 3080 laptop | final code, thinking off | 88% | 98% | 71% | 88% | 93% | 18 of 28 | 9 |
| improved-gpu-qwen38-27b | qwen3.8:27b | RTX 3080 laptop, part on CPU | final code, thinking off | 96% | 98% | 94% | 100% | 100% | 26 of 28 | 52 |

Where the best run (qwen3.8:27b) lands against the targets: tool choice 96%, retrieval 98%, facts 94%, citation 100%, refusal 100%, and 26 of 28 passing all meet them (25 of 28 as first scored; q12 counts since the scorer reads words). Speed doesn't: 52 s per answer, because the 27B model doesn't fit in 16 GB of VRAM and part of it runs on the CPU. The fastest run that comes close is qwen3.5:9b at 9 s per answer and 18 of 28 passing, with facts at 71%. The qwen2.5 runs miss the facts and pass targets.

Rescored with the current cases: q13 (QC week over week) now also checks the program-wide direction and rates. Program-wide, QC got better: 8 flags in 184 shifts, then 7 in 205, or 4.3 to 3.4 flags per 100 shifts. The baseline answered that it got worse, and most other runs said it got better without giving the program-wide rates; some of those had passed on the Harbor numbers alone. The rescore moved the baseline from 7 to 6 of 28 and qwen3.5:9b from 19 to 18, and lowered facts by up to a point on the other qwen2.5 runs. The qwen3.8:27b run above gave the right direction and rates and still passes.

What changed between the baseline and the final code:

- Helper views for common questions (contact rate, cost per door, weekly client report, staff status, QC flags with names, shifts to fix, registration results, QC call outcomes) and a `get_view` tool that returns a whole view, so the model reads values instead of writing SQL. `office: 'All offices'` means no filter, and a week filter is ignored on views without a week column.
- A schema guide with column meanings, an answer template (answer first, then numbers with citations), and three short examples that are not eval questions.
- Guardrails:
  - Real column names are sent back on SQL errors, with one retry.
  - A 0-row result gets a note, and repeating the same query is blocked.
  - A model that answers without calling any tool is told to look first.
  - An answer whose citations aren't among the sources actually returned gets the list of valid ids and one rewrite.
  - An answer with numbers that appear in no tool result gets one rewrite; if they're still unsupported, it's withheld as "I can't confirm".
  - Added in the v4 tuning: a question that names no office, answered from office rows without the matching `*_total` view, gets one nudge to read the program total and lead with it.
- For qwen3.x, Ollama's `think` flag is set to false, and any leaked `<think>` block is stripped from the answer.

Two earlier attempts at the improved code were stopped after a few cases because the model still made up numbers after empty results. A qwen2.5:14b attempt was also stopped: it answered without calling tools, and the grounding check withheld those answers. None of these are reported as runs. The demo (`demo/recorded_runs.json`) uses the qwen3.8:27b run, with the CPU baseline shown alongside.

### Tuning with a held-out split

After the runs above, the 28 cases were split into 14 dev and 14 held-out test cases (refusal cases on both sides; `split` in `cases.yaml`). Changes were tried on dev only, on qwen3.5:9b, one at a time:

| step | dev pass | dev facts | dev citation | s per answer |
| --- | --- | --- | --- | --- |
| starting point (improved-gpu-qwen35-9b) | 9 of 14 | 72% | 92% | 8 |
| grounding prompt: answer only from tool results, copy figures exactly, permission to decline | 9 of 14 | 72% | 92% | 7 |
| tool descriptions (answers, doesn't answer, example, get_view before SQL), routing policy, week filter on the flags view | 10 of 14 | 84% | 100% | 5 |
| structured citations: {text, source} lines with an enum of returned ids, rendered by code | 9 of 14 | 84% | 67% | 9 |
| same, plus code-assigned sources for lines whose figures match a result | 10 of 14 | 84% | 83% | 9 |
| business glossary (grain, date windows, denominators), structured citations off | 9 of 14 | 84% | 83% | 6 |
| drop citations to ids no tool returned | 10 of 14 | 84% | 100% | 6 |

Rescored with the current cases: every step's answer to q13 says QC got better but gives no program-wide rates (and wrongly says every office improved), so q13 now fails at each step; at the two structured-citation steps it had already failed. The order of the steps is unchanged.

Structured citations scored below typed citations plus the citation check on dev, so they are off by default (`PDA_STRUCTURED_CITATIONS=1` turns them on). The glossary made the model cite document ids that don't exist, and the last step removes those. Constrained JSON routing and per-model sampling settings were not tried.

Final comparison, all 28 cases run 3 times each at temperature 0 (`final-qwen35-9b-x3`):

| split | tool choice | retrieval | facts | citation | refusal | pass | pass^3 | s per answer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| dev | 83% | 96% | 84% | 100% | 100% | 10 of 14 | 10 of 14 | 6 |
| test (held out) | 92% | 100% | 78% | 100% | 100% | 10 of 14 | 10 of 14 | 10 |
| all 28 | 88% | 98% | 81% | 100% | 100% | 20 of 28 | 20 of 28 | 8 |

The same final code on qwen3.8:27b, 3 runs per case with a 16,384-token context (`final-qwen38-27b-dev-x3`, `final-qwen38-27b-test-x3`):

| split | tool choice | retrieval | facts | citation | refusal | pass | pass^3 | s per answer |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| dev | 100% | 96% | 92% | 100% | 100% | 12 of 14 | 12 of 14 | 57 |
| test (held out) | 92% | 100% | 88% | 100% | 100% | 12 of 14 | 12 of 14 | 59 |

Both tables are rescored with the current cases and scorer. The 27B held-out half was first scored 11 of 14 (facts 87%); q12 counts since the scorer reads counts written as words. The 27B dev answer to q13 said QC got worse ("3.9 to 5.0 flags per 100 shifts", "householding 2 to 5, all at Eastgate") while the rows it cited add up to 8 flags in 184 shifts, then 7 in 205 (4.3 to 3.4), and householding 2 to 4, one of them at Northside. It was scored as a pass until q13 checked the program-wide direction. The 9B answer has the direction right but gives no program-wide rates (and says every office improved, which Eastgate didn't), so it fails the stricter case too.

Cases the final qwen3.8:27b runs still get wrong:

- Held out:
  - q04 (regulars among active canvassers) counts registration canvassers too: 66, where the program plan's definition covers GOTV canvassers only (49 of 57).
  - q08 (untouched precincts) names the right dense untouched precincts but never totals their untouched doors (7,118).
  - q12 (shifts that need a conversation today) was scored a miss at first: it lists all four open flags with their evidence but writes the count as "Four", and the number scorer only read digits. It passes since the scorer reads counts written as words.
- Tuned:
  - q07 (the Oct 12 client report gap) explains the attempts and the rollback with correct per-office numbers, but never gives the program totals (1,484 reported against 1,281 on the dashboard).
  - q13 (QC week over week) reads its own rows backwards, as above.

On the held-out half, 27B is two cases ahead of 9B (12 against 10) and ten points higher on facts, at about six times the time per answer. The larger context is needed because a long second turn overflowed 8,192 tokens; Ollama then dropped the question from the conversation and the request failed.

Against the targets, qwen3.5:9b now meets retrieval, facts, citation, refusal, pass (20 of 28) and speed (8 s). It misses tool choice (88% against 90%). The held-out test facts score (78%) is below the dev score (84%), which is the gap the split is there to show. At temperature 0 the three runs rarely differ, so pass^3 equals pass here. Cases still failing: q04 (counts registration canvassers too), q05 (more doors vs second pass numbers), q07 (Oct 12 totals), q08 (dense untouched doors total), q11 (one name missed), q12 (summarized every flag instead of the open ones), q13 (no program-wide QC rates), q16 (Harbor duplicates total).

## Tests

`uv run pytest` covers:
- the SQL guard (allowed and rejected statements), the read-only role and the timeout;
- retrieval, the scorers, and the data stories the questions depend on;
- the API (`/ask`, `/offices`, `/evals`, `/recorded`, CORS) through FastAPI's TestClient, with a scripted model in place of a real one;
- the Claude backend through the same API and the eval runner, with a fake Messages client, so no key and no paid calls.

In `web/`, `npm test` (vitest) covers the question matcher, citation-to-source mapping and the markdown subset (markup in an answer stays text), and `npm run check` runs svelte-check.

## Limits

- The data is synthetic and built so each question has a clear answer. Real program data is messier: late clock-outs, turf changes, reassigned canvassers.
- A 7B model on CPU is slow (one to two minutes per question here, sometimes ten) and still makes mistakes the evals catch; see the per-case reports. Larger hosted models are in the model comparison; the Anthropic provider itself has not been run against the real API.
- The metric views do much of the work. That is a deliberate choice (definitions live in SQL, where they can be tested), but it means new kinds of questions need new views or the model has to write harder SQL.
- Fact checks look for numbers and names in the answer text. They can't tell a right number used to reach a wrong conclusion, so the per-case answers are worth reading alongside the scores. q13 is the example: it passed with a backwards conclusion until the case checked the program-wide direction too.
- Refusal detection looks for the fixed refusal sentence the prompt asks for.

## License

Apache 2.0. See `LICENSE`.
