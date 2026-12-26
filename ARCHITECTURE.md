# Architecture

Krikbuzz Live is one Node.js process. It serves the JSON API, the WebSocket hub, the replay simulator, and the built React client. A solo developer can follow a request from `server/src/index.js` without a second service.

## Diagram

```
Browser (React)
  |  HTTPS JSON                  WebSocket /ws?matchId=demo&since=N
  v                              v
Express API  --------------->  In-process hub (server/src/hub.js)
  |                              ^
  |                              | new ball
  v                              |
Live DB (Postgres or SQLite) <--  Simulator (every 3s)
  users, balls, runtime          |
                                 v
                          Read-only history.sqlite
                          (built offline, never fetched live)
```

There is no Redis and no second instance in this stage. G1 can add Redis pub/sub later without changing the ball message shape.

## Why this stack

- Node + Express + `ws` is small enough to explain line by line.
- When `DATABASE_URL` is set, Postgres (`pg` Pool) stores users, balls, predictions, chat, pitch tags, and commentary.
- When `DATABASE_URL` is unset, SQLite remains the local and CI fallback.
- History stays a bundled read-only SQLite file.
- React + Vite is a conventional mobile-first client.
- History is a bundled read-only SQLite file. Lookups are local and do not depend on a free database staying awake.

Postgres or Mongo would also work. They add a second moving part that a free host may pause.

## Data model

### Live database (Postgres when `DATABASE_URL` is set, otherwise `data/live.sqlite`)

**users**
- `id`, `email`, `name`, `password_hash`, `role` (`fan` or `admin`)

**balls**
- `match_id`, `seq`, `loop_number`, `delivery_index`, `payload` (the JSON ball message), `created_at`
- Primary key `(match_id, seq)`

**match_runtime**
- `match_id`, `last_seq`, `next_delivery_index`, `loop_number`, `oldest_seq`
- Survives process restart, so `seq` keeps increasing

**predictions**
- One row per user, match, loop, innings, and over
- `bucket` is `0-5`, `6-10`, or `11+`
- `points` and `result` stay empty until the over is settled

**chat_messages**
- Approved messages only: `match_id`, `user_id`, `name`, `text`, `created_at`

**ball_pitch_tags**
- Hand tags keyed by `match_id` and `delivery_index`

### Bundled history (`data/history.sqlite`)

- `players` for the 24 players in the final
- `batter_bowler`, `batter_ground`, `batter_phase`
- `chase_snapshots` for IPL second innings, end of each over
- `meta` records cutoff, competitions, join rule and sample threshold

### Demo file (`data/demo_match.json`)

The 233 deliveries of match 1535465, with Cricsheet player IDs attached.

## Scoring rules

- A wide or no-ball is not a legal ball. Overs use legal balls only.
- A wide is not a ball faced. A no-ball is a ball faced.
- Team runs = runs off the bat + extras.
- Batter runs = runs off the bat.
- Bowler runs = runs off the bat + wides + no-balls. Byes and leg-byes are not charged to the bowler.
- A run-out is a team wicket and not a bowler wicket.
- Retired hurt is not a wicket.

## Replay and sequence numbers

The simulator reads the next stored delivery, assigns `last_seq + 1`, scores the current loop only, writes the ball, then broadcasts.

When the 233rd ball of a loop is stored, `next_delivery_index` becomes 233. The next tick starts loop `n+1` at delivery 0. `seq` does not reset.

On restart, runtime is read from SQLite, so the next ball continues the same sequence.

The UI always shows that this is a replay.

## Reconnect flow

1. The client remembers the last `seq` it applied.
2. It opens `/ws?matchId=demo&since=<lastSeq>`.
3. The hub marks the socket as replaying and loads every stored ball with `seq > since`, ordered by `seq`.
4. Those balls are sent one by one. The send loop yields with `setImmediate`, so a live ball can arrive mid-replay.
5. Live balls that arrive during replay go into that client's queue, not straight to the socket.
6. After the missed list is finished, the queue is flushed. Any ball with `seq <= lastSeq` is skipped.
7. The hub sends `{ "type": "caught_up", "seq": <lastSeq> }`.
8. Later live balls are sent immediately.

That is how a ball bowled during catch-up is neither lost nor shown twice.

`GET /api/matches/:id/balls?since=<seq>` is the HTTP form of the same missed-ball list.

## History rules

- Built by `scripts/build_history.py`. The running server only reads `data/history.sqlite`.
- Date cut: `start_date < 2026-05-31`. The final itself is excluded.
- Competitions: IPL and men's T20 internationals.
- Player identity: Cricsheet identifier from `match_players` for that match.
- Balls faced exclude wides.
- Runs are runs off the bat.
- Under 12 balls: `sampleNote` is `"small sample"`.
- Similar chases: IPL only, same completed over, runs needed within 6, wickets within 1. Shown as a past-chase record, not a win probability.

Cross-check from this build:

| Query | Balls | Runs | Dismissals |
|---|---|---|---|
| Kohli v Rabada | 91 | 131 | 6 batter dismissals, 5 bowler wickets |
| Kohli v Rashid Khan | 82 | 109 | 2 |
| Kohli at Ahmedabad | 394 | 548 | 8 |

The research note listed 5 dismissals for Kohli v Rabada. This extract has a run-out on 5 Oct 2015 off Rabada. Counting only bowler-credited wickets gives 5.

## Auth

- Password hash: scrypt with a random salt.
- Token: HMAC-SHA256 over a base64url JSON payload with expiry. The server checks the signature and loads the user row, including role.
- Signup ignores any role field and always writes `fan`.
- Seed accounts come from environment variables.

## Storage growth

An endless loop would otherwise grow forever. After each insert the store deletes balls with `seq < last_seq - BALL_RETENTION + 1`. Default retention is 5000 balls.

`since` replay stays correct while the client's last seq is inside the retained window. Runtime `last_seq` is never rewound.

## Trade-offs

- One process is enough for the contest 50-client test. It is also the first thing that breaks at large fan-out.
- Extra JSON fields are allowed so the UI can render score and history from the ball message. The required `type` and `seq` fields stay present.
- Public read of the demo match keeps contract checks simple. Writes that change the match stay admin-only.
- Similar chases use IPL only, because adding associate T20Is pulls the target distribution down.
- Predictions, chat, commentary, Ask, recap and pitch tags are live.

## Commentary

The ball is written and broadcast before any commentary work. Facts for a delivery are a pure function of the delivery index: the same 233 balls always produce the same facts, even after a restart.

Code writes the finished commentary line first, including the opening clause that names the bowler, the batter and the outcome. If an AI key is present, the model may rewrite only the explanation after that opening. Names and numbers in the explanation are replaced with named tokens such as `{BATTER}`, `{BOWLER}` and `{H2H_RUNS}`, and each token is explained in the prompt. Code puts the real values back. A role check rejects a line that makes the bowler the scorer or the batter the bowler. Anonymous tokens were not enough: a real check swapped batter and bowler.

Only a validated AI line is cached, keyed by delivery index and facts version. A fallback line is shown immediately and is not cached, so a later loop can try the AI again within the rate limit. A background prewarm fills the cache before those balls are bowled. `npm run seed:commentary` writes `data/commentary_seed.json` when a key is available. The seed file contains lines only, never the key.

Ask parses the player or team and the metric in code, then answers from balls already bowled. If the question is ambiguous or not understood, it asks which player or says what it can answer.

## Predictions

`over` in the API is 1 to 20. A pick is accepted only before the first ball of that over in the current loop. When the over reaches six legal balls, or the innings ends, the server counts team runs, maps them to a bucket, and writes 10, 3, or 0. It then broadcasts `{ "type": "prediction_settled" }`.

## Chat

`POST /api/matches/:id/chat` needs a login. Each user may send 5 messages in 10 seconds. A local filter blocks empty text, links, spam, and a fixed list of abusive words. If `GEMINI_API_KEY` is set, Gemini may also reject a message. A rejected message returns 422 and is not stored or broadcast. Approved messages are stored and sent as `{ "type": "chat" }`.

## Match screen

The match screen keeps the V3 pitch layout. Ball order on the strip is still the delivery order. A pitch dot and a pitching note appear only when an admin has tagged that delivery. Untagged balls say pitching not recorded. Tags live in `ball_pitch_tags` and fan out as `{ "type": "pitch_tag" }` WebSocket messages.

Derived display numbers live in `client/src/matchMath.js`: balls left, runs needed, required rate, partnership, this over, and the bowler's spell. Those functions are covered by `server/test/match-math.test.js`. The score itself is still computed on the server.

## What breaks first at 100,000 fans

1. **One Node process and one WebSocket hub.** 100,000 sockets, each receiving a JSON ball every 3 seconds, will exhaust memory and CPU on a free VM long before SQLite does. The first split is several hub processes behind a load balancer, with Redis pub/sub so every hub sees every ball (G1).
2. **Fan-out cost.** Each ball is serialised and written once per socket. At that size the payload must stay small, and slow clients need backpressure or disconnects.
3. **Reconnect storms.** If the process restarts, 100,000 clients may all ask for missed balls at once. Replay should be bounded, and HTTP `since` should be cached or paginated.
4. **SQLite writes.** One writer is fine for one ball every 3 seconds. It is not the first bottleneck compared with socket fan-out.
5. **Free-host limits.** Sleep, monthly hour caps, and idle VM reclamation fail before application logic does.

## Hosting comparison (official docs, read 22 Dec 2026)

The live link must run for free and stay up until 31 Jan 2027 without anyone tending it. Persistent WebSockets and persistent storage are required.

| Option | Sleep / pause | WebSockets | Storage | Card | Stay up unattended? |
|---|---|---|---|---|---|
| [Render Free](https://render.com/docs/free) | Web service spins down after 15 minutes without inbound HTTP or WebSocket messages. Spin-up about one minute. | Supported, and inbound WS messages delay spindown ([changelog](https://render.com/changelog/free-web-services-now-remain-active-while-receiving-websocket-messages)). | Local disk is ephemeral. Free Postgres expires 30 days after creation. Free Key Value is in-memory only. | Not required for Free. | No. Overnight idle stops the process. Free Postgres cannot last until 31 Jan. |
| [Railway Free](https://docs.railway.com/pricing/free-plan) | Sleeps after 5 to 10 minutes without outbound traffic. A service that keeps sending traffic can stay awake. | Possible. | 0.5 GB volume; data kept if the service stops for credit exhaustion. | No card on Free. | Unlikely. $5 monthly credit. Docs say $5 covers about a month of 500 MB RAM **or** 0.25 vCPU **or** 100 GB egress, and real usage draws from all of them. Always-on plus a volume can exhaust the credit and stop the service. |
| [Fly.io Free](https://docs.fly.io/about/free-plan) | Without a card, each Machine is stopped after 5 minutes. | Possible on a Machine. | Volumes up to 5 GB. | Card required for $5/month and for runtime beyond 5 minutes. | Only with a card, and only while usage stays inside $5. Going over $5 moves the org to paid Developer billing. |
| [Koyeb Free](https://www.koyeb.com/docs/reference/instances) | Scales to zero after 1 hour without traffic. A held WebSocket counts as held traffic ([scale to zero](https://www.koyeb.com/docs/run-and-scale/scale-to-zero)). | Supported. | Free instances cannot attach volumes ([volumes](https://www.koyeb.com/docs/reference/volumes)). | Card required; $29 pre-authorisation ([pricing FAQ](https://www.koyeb.com/docs/faqs/pricing)). | No. Disk is not persistent, and signup is not card-free. |
| [Vercel Hobby](https://vercel.com/docs/functions/websockets) | Functions are request-scoped. | Supported, but a connection closes at max duration. Hobby max is 300 seconds ([duration](https://vercel.com/docs/functions/configuring-functions/duration)). | No local persistent disk for this Node process. | Hobby is free. | No. A match centre cannot keep one socket for a whole innings on Hobby. |
| [Cloudflare Workers Free](https://developers.cloudflare.com/workers/platform/limits/) + [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) | No idle spin-down of the public URL. Durable Objects can hibernate. | Supported, including hibernation. | SQLite-backed Durable Objects, 5 GB on Free. | [No card](https://www.cloudflare.com/plans/developer-platform/) for Workers Free. | Maybe, but Free limits are tight: 100,000 Worker requests/day, 10 ms CPU per Worker request, Durable Objects 100,000 requests/day and 100,000 row writes/day. A 3-second simulator is 28,800 alarms/day before any fan traffic. Also harder to explain in a 20-minute walkthrough. |
| [Oracle Cloud Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | Always Free VMs are not a PaaS sleep tier. | A normal VM can run this Node server. | Boot volume, minimum 47 GB, from 200 GB Always Free block storage. | [Most users need a credit card](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier.htm) for identity. Not charged unless the account is upgraded. | Best conventional fit. Caveats: home-region capacity, and [idle reclamation](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) if CPU, network and memory stay under 20% for 7 days. The looping simulator helps, but the owner should confirm the VM is still up after deploy. |

Databases considered for a split design:

- [Supabase Free](https://supabase.com/pricing): 500 MB, paused after 1 week of inactivity.
- [Neon Free](https://neon.com/faqs/free-plan-limits-and-quotas): 1 GB, scales to zero after 5 minutes, 100 CU-hours per project per month. Not enough for an always-on simulator.
- [Turso Free](https://turso.tech/pricing): 5 GB, no card. Useful later if the app is split. This stage does not need it.

### Recommendation

Host the single Node process on an **Oracle Cloud Always Free** Ubuntu VM, with `LIVE_DB_PATH` on the boot volume, a process manager such as systemd, and HTTPS through Caddy or nginx.

Why this one: it is the free option that can keep a normal WebSocket server and a SQLite file running without a 15-minute sleep, a 30-day database expiry, or a 300-second socket cap.

What the owner must provide:

- An Oracle Cloud account. Most signups need a mobile number and a credit card for verification.
- A chosen home region with Always Free capacity.
- The `.env` secrets: `TOKEN_SECRET`, and `DATABASE_URL` when Postgres is used. Seed account passwords stay optional.
- A domain is optional. The VM public IP can serve the contest link if TLS is set up.

This stage does not create that account or deploy.

If Oracle capacity is unavailable, the fallback that stays reachable without a card is Cloudflare Workers Free, but that needs a different runtime and a careful daily-limit budget. It is not the recommended first deploy for this codebase.
