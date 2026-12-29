# Web app

SvelteKit and TypeScript front end for the program data assistant: ask a question and see the answer with its citations, the tools the model called, and the SQL rows or document passages behind each number. It also has office tabs and a page on how the assistant is tested.

## Run it

```bash
npm install
npm run dev            # http://localhost:5173, demo mode
npm run check          # svelte-check
npm test               # vitest
npm run build          # static site in build/
npm run test:browser   # the built app in WebKit and Chromium: the chat never jumps or loses your place, and opens without a stylesheet that won't load (npx playwright install webkit chromium first)
```

## Demo mode and live mode

`PUBLIC_API_URL` is read at build (and dev) time.

- Unset or `demo`: demo mode. Answers come from the recorded runs in `../demo/recorded_runs.json`. The program's recorded questions sit in one sideways row of suggested questions under the chat, and a question picked from it leaves the row. A typed question is matched to the closest recorded question of the program on screen (`src/lib/match.ts`: exact text first, then shared words and keywords); anything else gets a note that the demo only has the recorded answers, with the nearest questions to pick. Office numbers come from `src/lib/demo/offices.json`, exported from the database with `uv run pda-offices`. No network calls.

`/offices?office=Northside` opens on that office's tab. `src/lib/demo/views.json` (`uv run pda-views`) holds every office view and its total, all rows, plus the documents split on their headings; the app doesn't use it. It is for hosts without Postgres: the voice agent on ebot.vote answers `get_view` and `search_documents` from it.
- Set to the API's address, for example `PUBLIC_API_URL=http://localhost:8000 npm run dev`: live mode. The app calls `POST /ask`, `GET /offices` and `GET /evals` (see `../docs/api.md`). Start the API with `PDA_CORS_ORIGINS=http://localhost:5173 uv run uvicorn program_data_assistant.api:app` from the repo root.

## How it's built

- `adapter-static` with an `index.html` fallback, so `build/` can be served by any static host.
- A stylesheet that won't load is asked for once more, and a page waits up to two seconds for it before it shows without (`src/lib/styles.ts`). The chat works either way. A script that won't load still brings up the error page.
- A switch in the header picks the program, Door to door canvassing (Riverbend Votes, the GOTV canvass) or Voter registration (Riverbend Registers). The Ask page shows that program's questions and keeps a conversation per program, and the Offices page its numbers. Registration questions are the `VR rate` category and any question about registrations (`src/lib/programs.ts`). The pick is kept in the browser, and `?program=registration` or `?program=canvass` opens on one.
- Answers are parsed into tokens (paragraphs, bullets, bold, code, citations) and rendered as text nodes, never as HTML, so nothing in an answer can inject markup.
- A citation like `[table:v_office_pace]` links to the rows source for that table; `[doc:qc-rules#gaps]` links to that passage.
- Plain CSS, no UI framework. The look follows the dashboards on ebot.vote, which show this app next to them: a dark teal sidebar (a Menu button on phones), a teal title bar, square panels, the offices' colours on the office tabs, Rajdhani for headings, labels and buttons, and IBM Plex Sans and Mono for reading and code, bundled with `@fontsource`.
