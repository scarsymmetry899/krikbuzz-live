# Krikbuzz Live

A real-time cricket match centre. This repository is a solo contest entry: login, sequenced balls, WebSocket catch-up, a labelled replay of the IPL 2026 final, history, commentary, predictions, and fan chat. The match is a replay, not a live broadcast.

**Data: Cricsheet (cricsheet.org), ODC-BY 1.0**

Cricsheet withholds some matches, including those involving the Afghanistan men's team and the Afghanistan Premier League. That gap is inherited here, so this is not a complete record of every men's T20I.

The bundled tables were built from Tigzig's ODC-BY copy of Cricsheet. Tigzig is not affiliated with Cricsheet. The live app never calls Cricsheet or Tigzig.

## What this stage does

- Fan signup and login. Passwords are hashed with scrypt. Login returns a Bearer token.
- Roles `fan` and `admin` are enforced on the server. Signup always creates a fan. Admin exists only as a seeded account.
- Every delivery is stored with an increasing `seq`.
- Scoreboard: runs, wickets, overs from legal balls only, and run rate.
- Full batting and bowling cards, including wides, no-balls, byes, leg-byes and run-outs.
- WebSocket fan-out at `/ws?matchId=<id>&since=<seq>`.
- Reconnect replay: missed balls in order, then live balls, with a queue for a ball that arrives during replay.
- Demo match id `demo`: replay of IPL 2026 final, match 1535465, 31 May 2026, Ahmedabad. GT 155/8, RCB 161/5. 233 deliveries. Labelled as a replay. One ball every 3 seconds, looping forever. Sequence numbers keep increasing across loops and restarts.
- History panel: batter v bowler, batter at this ground, batter by phase, and similar IPL chases. Samples under 12 balls are marked small.
- Mobile-first UI with loading, empty, error, reconnecting and catching-up states.
- Server commentary for every ball. The ball is broadcast first. A separate WebSocket message `{ "type": "commentary", "seq", "text", "source" }` follows. `GET /api/matches/:id/balls` adds a `commentary` field when the line is stored.
- `POST /api/matches/:id/ask` `{ "question" }` → `{ "answer" }`.
- `GET /api/matches/:id/recap?since=<seq>` returns a short "While you were away" text.
- `GET /api/matches/:id/pitch-tags` needs a login and returns hand-tagged deliveries.
- `PUT` and `DELETE /api/matches/:id/pitch-tags/:deliveryIndex` are admin only. A tag stores length, line, and `x`/`y` from 0 to 1. Fans see a pitch note and dot only when a tag exists.
- Predictions: `POST /api/matches/:id/predictions` with `{ innings, over, bucket }`. Picks lock when that over starts. A finished over scores 10 for the exact bucket, 3 for an adjacent bucket, otherwise 0.
- `GET /api/matches/:id/leaderboard` and `GET /api/matches/:id/predictions`.
- Fan chat: `GET` and `POST /api/matches/:id/chat`. Five messages per 10 seconds. Rejected messages return 422 and are not stored.

## Demo accounts

Seeded from `.env` when the matching email and password are set. Signup cannot create an admin. Production startup does not require `SEED_ADMIN_PASSWORD`.

- Fan: `fan@krikbuzz.local` with `SEED_FAN_PASSWORD`
- Admin: `admin@krikbuzz.local` with `SEED_ADMIN_PASSWORD`

## API and WebSocket

- `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me`
- `GET /api/matches/demo`, `GET /api/matches/demo/balls?since=<seq>`
- `WS /ws?matchId=demo&since=<seq>` sends `hello`, missed `ball` messages, queued live balls, stored `commentary`, then `caught_up`. Later messages include `pitch_tag`, `prediction_settled`, and `chat`.
- `POST /api/matches/demo/ask`, `GET /api/matches/demo/recap?since=<seq>`
- `POST /api/matches/demo/predictions`, `GET /api/matches/demo/predictions`, `GET /api/matches/demo/leaderboard`
- `GET` and `POST /api/matches/demo/chat`
- Unknown `/api/*` paths return JSON `{ "error": "Not found" }`

## Setup

Needs Node.js 22 or 24. This stage was tested on Node 22.24.0 and Node 24.24.0. Rebuilding history also needs Python 3 with `duckdb`. The app itself does not. `server/.npmrc` sets `ignore-scripts=true` so `npm ci` can use the better-sqlite3 prebuild without Python or a compiler.

```bash
cp .env.example .env
# Edit .env: set TOKEN_SECRET. Seed passwords are optional.
# Set DATABASE_URL to persist live data in Postgres. Leave it unset to use SQLite.
npm ci --prefix server
npm ci --prefix client
npm run build --prefix client
npm start
```

Open http://localhost:3000

The repo already contains the small derived files the app needs:

- `data/history.sqlite`
- `data/demo_match.json`
- `data/venue_map.json`

You do not need the raw parquet files to run the app.

### Rebuild history (optional)

1. Put the Cricsheet/Tigzig parquet files in `data/raw/`:
   - `ball_by_ball.parquet`
   - `match_info.parquet`
   - `match_players.parquet`
2. `pip install duckdb`
3. `npm run build:history`

History uses only matches with `start_date` before 31 May 2026. Joins use per-match Cricsheet player identifiers, not names. Competitions: Indian Premier League and men's T20 internationals. Similar-chase snapshots are IPL only.

## Test logins

After you set the seed values in `.env`, the server creates or updates these accounts on startup:

| Role | Email | Password |
|---|---|---|
| fan | value of `SEED_FAN_EMAIL` | value of `SEED_FAN_PASSWORD` |
| admin | value of `SEED_ADMIN_EMAIL` | value of `SEED_ADMIN_PASSWORD` |

Example values for local use are in `.env.example`. Change them before any public host.

`POST /api/matches/demo/simulate` is admin only. Send `Authorization: Bearer <admin token>`.

## Tests

```bash
npm test
```

With the server running:

```bash
npm run test:reconnect
npm run test:load
```

`test:load` opens 50 WebSocket clients and reports measured latency from each ball's `emittedAt` timestamp.

## Contract notes

Required paths and message fields are kept as specified:

- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup` and `POST /api/auth/login` → `{ "token", "user" }`
- `GET /api/matches` lists live, upcoming, and recent ESPN cricket matches plus the `demo` replay
- `GET /api/matches/:id` where `:id` is `demo` or `espn:<leagueId>:<eventId>`
- `GET /api/matches/:id/balls?since=<seq>` → `{ "balls": [...] }`
- WebSocket `/ws?matchId=<id>&since=<seq>`; each ball is `{ "type": "ball", "seq": <int>, ... }`
- `POST /api/matches/:id/simulate` admin only

Where the brief is silent, this stage also returns extra fields (`score`, `delivery`, `history`, `emittedAt`) and extra WebSocket types `hello` and `caught_up`. Clients that only look at `type: "ball"` still work.

Read endpoints for the demo match are public so a contract check can fetch balls without guessing an auth scheme. The UI still asks fans to log in. Simulate requires an admin Bearer token.

## Storage growth

The demo loops forever. The live database keeps the latest `BALL_RETENTION` balls (default 5000) and deletes older ones. Sequence numbers still increase. A client whose `since` is inside that window gets every missed ball. A client away longer than the window cannot recover the pruned balls; the UI then continues from the balls that remain. 5000 balls is about 4 hours of this replay.

## Vercel

`vercel.json` builds the Vite client and sends API traffic to `api/index.js`. On Vercel the background simulator is off. Each match request advances any balls that are due, and the client polls `GET /api/matches/demo/balls` if the WebSocket is down or quiet. On Vercel or Postgres that catch-up emits at most 3 balls and stops after 3500 ms, so a request stays inside the serverless timeout; later polls emit the rest. `GET /api/matches/:id/balls` loads commentary and pitch tags in one query each. Set `DATABASE_URL` and `TOKEN_SECRET` in the Vercel project. `GEMINI_API_KEY` stays optional.

## Hosting

When `DATABASE_URL` is set, live data is stored in Postgres. The server creates the tables on startup and enables row level security on each public table. When `DATABASE_URL` is unset, the app keeps the SQLite fallback. If the app folder is read-only, SQLite writes `/tmp/krikbuzz-live.sqlite`.

`TOKEN_SECRET` is used when it is set. If it is missing in production, the server generates one and stores it in the live database. `GEMINI_API_KEY` stays optional: without it, the seeded commentary lines still play. `SEED_ADMIN_PASSWORD` is never required to boot.

Do not treat a sleeping free PaaS as "always up". See `ARCHITECTURE.md` for the comparison.

## Feature status

| Item | Status |
|---|---|
| M1 Auth and roles | Built |
| M2 Live feed and scorecard | Built |
| M3 Realtime and reconnect | Built |
| M4 Predictions | Built. Call the over locks at over start and scores 10 / 3 / 0. |
| M5 Chat | Built. Rate limit 5 per 10 seconds, local filter, optional Gemini check. |
| M6 AI commentary and Ask | Built. The V3 client shows live commentary and Ask answers. |
| M7 UI states and basics | Built for this stage |
| History foundation | Built |
| Design stage: pitch interface | Built |
| Sound, voice, terms, pitch map | Built. Pitch notes appear only for hand-tagged balls. |

## Commentary and Ask

Code computes the facts. An AI model may only word those facts. If there is no `GEMINI_API_KEY`, the server writes the line itself and the app still works.

Default model name: `gemini-3.5-flash-lite`. Google's model list names this as the current Flash-Lite text model, and `gemini-2.5-flash` requests are documented as routing to it: [models](https://ai.google.dev/gemini-api/docs/models).

Free-tier limits are not published as a fixed table. Google says limits depend on the model and usage tier, are applied per project, and can be viewed in Google AI Studio. Specified limits are not guaranteed. Exceeding RPM, input TPM or RPD returns HTTP 429. Requests per day reset at midnight Pacific time. See [rate limits](https://ai.google.dev/gemini-api/docs/rate-limits). This server rate-limits commentary calls, queues them, and backs off for 15 seconds after a 429. Only validated AI lines are cached, by delivery index and facts version. A fallback line is not cached, so a later loop can retry within the limit. After every delivery has a cached AI line, the next loop makes no new AI call.

The real Gemini path was not tested here, because no API key was available. Tests use a fake provider. Never put a key in the repo, logs, or browser.

Ask parses the player or team and the metric in code: runs, balls, fours, sixes, strike rate, wickets, economy, best bowler, top scorer, head to head, ground, phase, partnership, over, chase, and the result. It can also explain a small glossary of cricket terms. "Where did the last ball pitch?" answers from a hand tag when one exists, and otherwise says pitching is not recorded for this ball. Weather, line, length, shot and fielding get "The data does not record that." An unclear question gets a short note of what Ask can answer.

To generate a seed file of AI lines, set `GEMINI_API_KEY` and run `npm run seed:commentary`. That path has not been run here.

## AI usage log

AI coding agents wrote the code in this repository, including the server, client, tests, history build script and these docs. The human owner still has to be able to explain every line in the walkthrough.

What was checked:

- The IPL 2026 final replay was scored from the 233 stored deliveries and ends GT 155/8, RCB 161/5.
- History figures were recomputed from the parquet files with ID joins and a date cut before 31 May 2026.
- Kohli v Rashid Khan: 82 balls, 109 runs, 2 dismissals. Matches the research note.
- Kohli at Ahmedabad: 394 balls, 548 runs. Matches the research note.
- Kohli v Rabada: 91 balls, 131 runs. Dismissals are 6 if run-outs count, and 5 if only bowler-credited wickets count. The research note said 5. The 2015-10-05 T20I ball is a run-out off Rabada. This app stores both numbers.
- Review caught the history panel counting that run-out as a Rabada wicket, so the batter v bowler row showed "out 6". The panel now shows bowler-credited wickets on that row, and labels any other dismissal separately. Ground and phase rows still show every time the batter was out.
- Unit tests cover wides, no-balls, byes, run-outs, over changes and maidens.
- Contract tests cover health, signup, login, roles, balls `since`, and admin simulate.
- Reconnect tests check order, gaps and duplicates, including a ball that arrives during replay.
- The 50-client script reports measured latency. Those numbers belong in the stage report, not as invented claims.
- Commentary tests check all 233 replay balls, Kohli v Rabada and Kohli v Rashid Khan facts, validator rejects, a slow provider that does not delay the ball, zero AI calls on the second loop, and Ask refusal for unrecorded questions.
- The live Gemini API was not called from this workspace. No key was available here.
- A later check by the project owner, using gemini-3.5-flash-lite on the earlier wording code, produced two false lines that still passed validation: "K Rabada hits V Kohli for six" and "Arshad Khan hits V Kohli for six". The model saw only anonymous tokens, so it swapped batter and bowler. The design now keeps the opening clause in code, gives the model named tokens such as {BATTER} and {BOWLER}, and rejects a line that makes the bowler the scorer or the batter the bowler. That live check was not repeated here.
- Design stage: an AI coding agent rebuilt the interface from the approved pitch direction. Checked in the browser at 320, 390, 768 and 1440 px, including login, a four, a six, a caught wicket, a stumped wicket, an lbw, a wide, an over with extra deliveries, the chase, and reconnecting. The replay has no bowled wicket, no-ball or bye, so those shapes were checked as drawings, not as live balls.

No secrets are stored in the repo. `.env` is gitignored.

## Licence and credit

Match data: Cricsheet, Open Data Commons Attribution License 1.0.

Application code in this repo is original work for this contest entry.
