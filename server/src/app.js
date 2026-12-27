const http = require("http");
const path = require("path");
const fs = require("fs");
const express = require("express");
const { WebSocketServer } = require("ws");
const config = require("./config");
const { hashPassword, verifyPassword, signToken, readToken, publicUser } = require("./auth");
const { createHub } = require("./hub");
const { answerQuestion } = require("./ask");
const { recapSince } = require("./recap");
const { createPitchTagStore, validateTag } = require("./pitchTags");
const { createPredictionStore } = require("./predictions");
const { createChatStore } = require("./chat");
const { moderateMessage } = require("./moderation");
const { parseMatchId } = require("./liveFeed");
const { createLiveMatchService } = require("./liveMatch");
const { createAiInsights } = require("./aiInsights");

function wrap(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

function createApp({ liveDb, matchStore, history, commentary, provider, catchUpMatch, liveFeed }) {
  async function catchUp(matchId) {
    if (matchId && matchId !== "demo") return;
    if (catchUpMatch) await catchUpMatch(matchId || "demo");
  }
  const liveMatches = liveFeed ? createLiveMatchService({ liveFeed, history }) : null;
  const aiInsights = createAiInsights({ provider });
  const liveStore = liveMatches ? liveMatches.matchStoreFacade() : null;
  function storeFor(matchId) {
    return matchId === "demo" ? matchStore : liveStore;
  }
  function knownMatch(matchId) {
    const parsed = parseMatchId(matchId);
    if (!parsed) return false;
    if (parsed.kind === "demo") return true;
    return Boolean(liveMatches);
  }
  const app = express();
  const hub = createHub();
  const pitchTags = createPitchTagStore(liveDb);
  const predictions = createPredictionStore(liveDb, matchStore, storeFor);
  const chat = createChatStore(liveDb);
  const chatHits = new Map();

  async function settleAndBroadcast(ball) {
    const settled = await predictions.settleAfterBall(ball);
    if (settled && settled.settled.length) {
      hub.broadcastMatchEvent("demo", {
        type: "prediction_settled",
        matchId: "demo",
        loopNumber: settled.loopNumber,
        innings: settled.innings,
        over: settled.over,
        runs: settled.runs,
        bucket: settled.actual,
        results: settled.settled,
      });
    }
    return settled;
  }
  app.use(express.json({ limit: "32kb" }));

  const findUserByEmail = liveDb.prepare("SELECT * FROM users WHERE email = ?");
  const findUserById = liveDb.prepare("SELECT * FROM users WHERE id = ?");
  const insertUser = liveDb.prepare(`
    INSERT INTO users (email, name, password_hash, role, created_at)
    VALUES (?, ?, ?, 'fan', ?)
  `);

  async function authOptional(req, _res, next) {
    try {
      const header = req.headers.authorization || "";
      const token = header.startsWith("Bearer ") ? header.slice(7) : null;
      const payload = token ? readToken(token, config.tokenSecret) : null;
      req.user = payload ? await findUserById.get(payload.sub) : null;
      next();
    } catch (error) {
      next(error);
    }
  }

  function requireAuth(req, res, next) {
    authOptional(req, res, () => {
      if (!req.user) return res.status(401).json({ error: "Login required" });
      next();
    });
  }

  function requireAdmin(req, res, next) {
    requireAuth(req, res, () => {
      if (req.user.role !== "admin") {
        return res.status(403).json({ error: "Admin only" });
      }
      next();
    });
  }

  function issueToken(user) {
    return signToken(
      { sub: user.id, role: user.role, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 },
      config.tokenSecret
    );
  }

  app.get("/api/health", (_req, res) => {
    res.setHeader("x-krikbuzz-websocket", process.env.VERCEL ? "0" : "1");
    res.json({
      status: "ok",
      ai: {
        provider: provider?.name || "none",
        model: config.geminiModel,
      },
    });
  });

  app.post("/api/auth/signup", wrap(async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const name = String(req.body?.name || "").trim();
    if (!email || !password || !name) {
      return res.status(400).json({ error: "email, password and name are required" });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: "password must be at least 8 characters" });
    }
    if (await findUserByEmail.get(email)) {
      return res.status(409).json({ error: "email already registered" });
    }
    const info = await insertUser.run(email, name, hashPassword(password), new Date().toISOString());
    const user = await findUserById.get(info.lastInsertRowid);
    res.status(201).json({ token: issueToken(user), user: publicUser(user) });
  }));

  app.post("/api/auth/login", wrap(async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const user = await findUserByEmail.get(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: "invalid email or password" });
    }
    res.json({ token: issueToken(user), user: publicUser(user) });
  }));

  app.get("/api/auth/me", requireAuth, (req, res) => {
    res.json({ user: publicUser(req.user) });
  });

  app.get("/api/matches", wrap(async (_req, res) => {
    await catchUp("demo");
    const snap = await matchStore.snapshot("demo");
    if (!liveFeed) {
      return res.json({
        matches: [
          {
            id: snap.id,
            label: snap.label,
            replay: true,
            teams: snap.teams,
            venue: snap.venue,
            date: snap.date,
            score: snap.score,
            lastSeq: snap.lastSeq,
          },
        ],
      });
    }
    const matches = await liveFeed.listMatches(snap);
    res.json({ matches });
  }));

  app.get("/api/matches/:id", wrap(async (req, res) => {
    const matchId = req.params.id;
    if (!knownMatch(matchId)) return res.status(404).json({ error: "match not found" });
    res.setHeader("x-krikbuzz-websocket", process.env.VERCEL || matchId !== "demo" ? "0" : "1");
    if (matchId === "demo") {
      await catchUp("demo");
      return res.json(await matchStore.snapshot("demo"));
    }
    try {
      res.json(await liveMatches.snapshot(matchId));
    } catch (error) {
      res.status(error.status || 502).json({ error: error.status === 404 ? "match not found" : "Live match feed is unavailable" });
    }
  }));

  app.get("/api/matches/:id/balls", wrap(async (req, res) => {
    const matchId = req.params.id;
    if (!knownMatch(matchId)) return res.status(404).json({ error: "match not found" });
    const since = Number(req.query.since ?? 0);
    if (!Number.isFinite(since) || since < 0) {
      return res.status(400).json({ error: "since must be a non-negative integer" });
    }
    if (matchId !== "demo") {
      try {
        const snap = await liveMatches.snapshot(matchId);
        const balls = await liveMatches.listBallsSince(matchId, since);
        return res.json({
          balls,
          oldestSeq: snap.oldestSeq,
          lastSeq: snap.lastSeq,
          preMatchNote: snap.preMatchNote || (balls.length ? null : "The first ball has not been bowled yet."),
        });
      } catch (error) {
        return res.status(error.status || 502).json({ error: error.status === 404 ? "match not found" : "Live match feed is unavailable" });
      }
    }
    await catchUp("demo");
    const stored = await matchStore.listBallsSince("demo", since);
    const withCommentary = commentary ? await commentary.attachMany("demo", stored, since) : stored;
    const tags = await pitchTags.listMap("demo");
    const balls = withCommentary.map((ball) => {
      const tag = tags.get(ball.deliveryIndex);
      return tag ? { ...ball, pitchTag: tag } : ball;
    });
    const snap = await matchStore.snapshot("demo");
    res.json({
      balls,
      oldestSeq: snap.oldestSeq,
      lastSeq: snap.lastSeq,
    });
  }));

  app.get("/api/matches/:id/scorecard", wrap(async (req, res) => {
    const matchId = req.params.id;
    if (!knownMatch(matchId)) return res.status(404).json({ error: "match not found" });
    if (matchId === "demo") {
      await catchUp("demo");
      const snap = await matchStore.snapshot("demo");
      return res.json({ matchId, status: snap.status, innings: snap.innings, squads: [], preMatchNote: null });
    }
    try {
      res.json(await liveMatches.scorecard(matchId));
    } catch (error) {
      res.status(error.status || 502).json({ error: error.status === 404 ? "match not found" : "Live match feed is unavailable" });
    }
  }));

  app.get("/api/matches/:id/h2h", wrap(async (req, res) => {
    const matchId = req.params.id;
    if (!knownMatch(matchId)) return res.status(404).json({ error: "match not found" });
    if (matchId === "demo") {
      const snap = await matchStore.snapshot("demo");
      return res.json({ history: snap.lastBall?.history || null, meta: history.meta, fallback: false });
    }
    try {
      const body = await liveMatches.h2h(matchId);
      res.json({ ...body, meta: history.meta });
    } catch (error) {
      res.status(error.status || 502).json({ error: error.status === 404 ? "match not found" : "Live match feed is unavailable" });
    }
  }));

  app.get("/api/matches/:id/history", wrap(async (req, res) => {
    const matchId = req.params.id;
    if (!knownMatch(matchId)) return res.status(404).json({ error: "match not found" });
    if (matchId !== "demo") {
      try {
        const body = await liveMatches.h2h(matchId);
        return res.json({ history: body.history, meta: history.meta });
      } catch (error) {
        return res.status(error.status || 502).json({ error: error.status === 404 ? "match not found" : "Live match feed is unavailable" });
      }
    }
    const snap = await matchStore.snapshot("demo");
    if (!snap.lastBall) {
      return res.json({ history: null, meta: history.meta });
    }
    res.json({ history: snap.lastBall.history, meta: history.meta });
  }));

  app.post("/api/matches/:id/simulate", requireAdmin, wrap(async (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    const ball = await matchStore.emitNextBall("demo");
    hub.broadcastBall("demo", ball);
    if (commentary) commentary.schedule(ball, hub);
    await settleAndBroadcast(ball);
    res.json({ ball });
  }));

  app.get("/api/matches/:id/pitch-tags", requireAuth, wrap(async (req, res) => {
    const matchId = req.params.id;
    if (!knownMatch(matchId)) return res.status(404).json({ error: "match not found" });
    res.json({ tags: await pitchTags.list(matchId) });
  }));

  app.put("/api/matches/:id/pitch-tags/:deliveryIndex", requireAdmin, wrap(async (req, res) => {
    const matchId = req.params.id;
    if (!knownMatch(matchId)) return res.status(404).json({ error: "match not found" });
    const deliveryIndex = Number(req.params.deliveryIndex);
    const lastIndex =
      matchId === "demo"
        ? matchStore.demoMatch.deliveries.length - 1
        : ((await liveMatches.snapshot(matchId)).deliveriesInLoop || 0) - 1;
    if (!Number.isInteger(deliveryIndex) || deliveryIndex < 0 || deliveryIndex > lastIndex) {
      return res.status(400).json({ error: "deliveryIndex must be a stored delivery" });
    }
    const parsed = validateTag(req.body || {});
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const tag = await pitchTags.save(matchId, deliveryIndex, parsed, req.user.id);
    hub.broadcastPitchTag(matchId, { type: "pitch_tag", matchId, deliveryIndex, tag });
    res.json({ tag });
  }));

  app.delete("/api/matches/:id/pitch-tags/:deliveryIndex", requireAdmin, wrap(async (req, res) => {
    const matchId = req.params.id;
    if (!knownMatch(matchId)) return res.status(404).json({ error: "match not found" });
    const deliveryIndex = Number(req.params.deliveryIndex);
    const lastIndex =
      matchId === "demo"
        ? matchStore.demoMatch.deliveries.length - 1
        : ((await liveMatches.snapshot(matchId)).deliveriesInLoop || 0) - 1;
    if (!Number.isInteger(deliveryIndex) || deliveryIndex < 0 || deliveryIndex > lastIndex) {
      return res.status(400).json({ error: "deliveryIndex must be a stored delivery" });
    }
    await pitchTags.clear(matchId, deliveryIndex);
    hub.broadcastPitchTag(matchId, { type: "pitch_tag", matchId, deliveryIndex, tag: null });
    res.json({ cleared: true, deliveryIndex });
  }));

  app.get("/api/matches/:id/recap", wrap(async (req, res) => {
    const matchId = req.params.id;
    if (!knownMatch(matchId)) return res.status(404).json({ error: "match not found" });
    const since = Number(req.query.since ?? 0);
    if (!Number.isFinite(since) || since < 0) {
      return res.status(400).json({ error: "since must be a non-negative integer" });
    }
    if (matchId !== "demo") {
      try {
        return res.json(await liveMatches.recap(matchId, since));
      } catch (error) {
        return res.status(error.status || 502).json({ error: error.status === 404 ? "match not found" : "Live match feed is unavailable" });
      }
    }
    await catchUp("demo");
    const balls = await matchStore.listBallsSince("demo", 0);
    res.json(recapSince(balls, since, matchStore.demoMatch.targetRuns, matchStore.demoMatch.players));
  }));

  app.post("/api/matches/:id/predictions", requireAuth, wrap(async (req, res) => {
    const matchId = req.params.id;
    if (!knownMatch(matchId)) return res.status(404).json({ error: "match not found" });
    if (matchId === "demo") await catchUp("demo");
    else await predictions.settleLiveMatch(matchId);
    const innings = Number(req.body?.innings);
    const over = Number(req.body?.over);
    const bucket = String(req.body?.bucket || "");
    const placed = await predictions.place({ matchId, userId: req.user.id, innings, over, bucket });
    if (placed.error) return res.status(placed.status).json({ error: placed.error });
    res.json({ prediction: placed.prediction, open: await predictions.open(matchId) });
  }));

  app.get("/api/matches/:id/predictions", requireAuth, wrap(async (req, res) => {
    const matchId = req.params.id;
    if (!knownMatch(matchId)) return res.status(404).json({ error: "match not found" });
    if (matchId === "demo") await catchUp("demo");
    else await predictions.settleLiveMatch(matchId);
    res.json({ open: await predictions.open(matchId), picks: await predictions.listUser(matchId, req.user.id) });
  }));

  app.get("/api/matches/:id/leaderboard", wrap(async (req, res) => {
    const matchId = req.params.id;
    if (!knownMatch(matchId)) return res.status(404).json({ error: "match not found" });
    res.json({ leaderboard: await predictions.leaderboard(matchId) });
  }));

  app.get("/api/matches/:id/chat", wrap(async (req, res) => {
    const matchId = req.params.id;
    if (!knownMatch(matchId)) return res.status(404).json({ error: "match not found" });
    if (matchId === "demo") await catchUp("demo");
    res.json({ messages: await chat.list(matchId) });
  }));

  app.post("/api/matches/:id/chat", requireAuth, wrap(async (req, res) => {
    const matchId = req.params.id;
    if (!knownMatch(matchId)) return res.status(404).json({ error: "match not found" });
    if (matchId === "demo") await catchUp("demo");
    const now = Date.now();
    const hits = (chatHits.get(req.user.id) || []).filter((time) => now - time < 10000);
    if (hits.length >= 5) {
      return res.status(429).json({ error: "You can send 5 messages every 10 seconds. Try again shortly." });
    }
    const text = String(req.body?.text || "").trim();
    const verdict = await moderateMessage(text, provider);
    if (!verdict.ok) return res.status(422).json({ error: verdict.reason });
    hits.push(now);
    chatHits.set(req.user.id, hits);
    const message = await chat.add(matchId, req.user, text);
    hub.broadcastMatchEvent(matchId, { type: "chat", matchId, message });
    res.status(201).json({ message });
  }));
  const askHits = new Map();
  app.post("/api/matches/:id/ask", wrap(async (req, res) => {
    const matchId = req.params.id;
    if (!knownMatch(matchId)) return res.status(404).json({ error: "match not found" });
    if (matchId === "demo") await catchUp("demo");
    await new Promise((resolve, reject) => {
      authOptional(req, res, (error) => (error ? reject(error) : resolve()));
    });
    const key = req.user ? `user:${req.user.id}` : `ip:${req.ip}`;
    const now = Date.now();
    const hits = (askHits.get(key) || []).filter((time) => now - time < 60000);
    if (hits.length >= config.askPerMinute) {
      return res.status(429).json({ error: "Too many questions. Try again shortly." });
    }
    hits.push(now);
    askHits.set(key, hits);
    const question = String(req.body?.question || "");
    if (matchId !== "demo") {
      try {
        const result = await liveMatches.ask(matchId, question, provider);
        return res.json({ answer: result.answer, suggestions: result.suggestions || [], source: result.source || "code" });
      } catch (error) {
        return res.status(error.status || 502).json({ error: error.status === 404 ? "match not found" : "Live match feed is unavailable" });
      }
    }
    const snap = await matchStore.snapshot("demo");
    const historyRow = snap.lastBall?.history || null;
    const knownNames = matchStore.demoMatch.players.map((player) => player.name);
    const deliveries = snap.lastBall
      ? (await matchStore.loopDeliveriesUntil("demo", snap.lastBall.loopNumber, snap.lastBall.seq)).map((ball) => ball.delivery)
      : [];
    const lastIndex = snap.lastBall?.deliveryIndex;
    const result = await answerQuestion({
      question,
      snap,
      history: historyRow,
      provider,
      knownNames,
      deliveries,
      players: matchStore.demoMatch.players,
      teams: matchStore.demoMatch.teams,
      ground: matchStore.demoMatch.ground,
      historyApi: history,
      targetRuns: matchStore.demoMatch.targetRuns,
      tossWinner: matchStore.demoMatch.tossWinner,
      tossDecision: matchStore.demoMatch.tossDecision,
      pitchTag: lastIndex == null ? null : await pitchTags.get("demo", lastIndex),
    });
    res.json({ answer: result.answer, suggestions: result.suggestions || [], source: result.source || "code" });
  }));

  app.get("/api/matches/:id/ai-insights", wrap(async (req, res) => {
    const matchId = req.params.id;
    if (!knownMatch(matchId)) return res.status(404).json({ error: "match not found" });
    const refresh = String(req.query.refresh || "") === "1";
    if (matchId === "demo") {
      await catchUp("demo");
      const snap = await matchStore.snapshot("demo");
      const deliveries = snap.lastBall
        ? (await matchStore.loopDeliveriesUntil("demo", snap.lastBall.loopNumber, snap.lastBall.seq)).map((ball) => ball.delivery)
        : [];
      const lastIndex = snap.lastBall?.deliveryIndex;
      const insights = await aiInsights.getInsights({
        matchId,
        snapshot: snap,
        balls: [],
        refresh,
        extras: {
          deliveries,
          ground: matchStore.demoMatch.ground,
          pitchTag: lastIndex == null ? null : await pitchTags.get("demo", lastIndex),
        },
      });
      return res.json(insights);
    }
    try {
      const pack = await liveMatches.load(matchId);
      const insights = await aiInsights.getInsights({
        matchId,
        snapshot: pack.snapshot,
        balls: pack.balls,
        refresh,
      });
      return res.json(insights);
    } catch (error) {
      return res.status(error.status || 502).json({ error: error.status === 404 ? "match not found" : "Live match feed is unavailable" });
    }
  }));

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  const clientDist = path.resolve(__dirname, "../../client/dist");
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api") || req.path.startsWith("/ws")) return next();
      res.sendFile(path.join(clientDist, "index.html"));
    });
  }

  app.use((error, _req, res, _next) => {
    console.error(error);
    if (!res.headersSent) res.status(500).json({ error: "Server error" });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: "/ws" });

  wss.on("connection", (ws, req) => {
    void (async () => {
      const url = new URL(req.url, "http://localhost");
      const matchId = url.searchParams.get("matchId");
      const since = Number(url.searchParams.get("since") ?? 0);
      if (!knownMatch(matchId) || !Number.isFinite(since) || since < 0) {
        ws.close(1008, "matchId and since are required");
        return;
      }
      const client = { ws, matchId, lastSeq: since, replaying: true, queue: [] };
      hub.add(client);
      await catchUp(matchId);
      const missed =
        matchId === "demo" ? await matchStore.listBallsSince(matchId, since) : await liveMatches.listBallsSince(matchId, since);
      const snap = matchId === "demo" ? await matchStore.snapshot(matchId) : await liveMatches.snapshot(matchId);
      const commentaryBySeq =
        matchId === "demo"
          ? commentary
            ? await commentary.listMap(matchId, since)
            : null
          : new Map(missed.filter((ball) => ball.commentary).map((ball) => [Number(ball.seq), ball.commentary]));
      hub.send(client, {
        type: "hello",
        matchId,
        since,
        lastSeq: snap.lastSeq,
      });
      hub.replayThenLive(client, missed, (seq) => (commentaryBySeq ? commentaryBySeq.get(Number(seq)) || null : null));
      ws.on("close", () => hub.remove(client));
      ws.on("error", () => hub.remove(client));
    })().catch(() => {
      try {
        ws.close(1011, "replay failed");
      } catch {
        // The socket may already be closed.
      }
    });
  });

  return { app, server, hub, wss, pitchTags, predictions, settleAndBroadcast };
}

module.exports = { createApp };
