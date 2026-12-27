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

function wrap(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

function createApp({ liveDb, matchStore, history, commentary, provider, catchUpMatch }) {
  async function catchUp(matchId) {
    if (catchUpMatch) await catchUpMatch(matchId);
  }
  const app = express();
  const hub = createHub();
  const pitchTags = createPitchTagStore(liveDb);
  const predictions = createPredictionStore(liveDb, matchStore);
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
    res.json({ status: "ok" });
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
    res.json({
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
  }));

  app.get("/api/matches/:id", wrap(async (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    res.setHeader("x-krikbuzz-websocket", process.env.VERCEL ? "0" : "1");
    await catchUp("demo");
    res.json(await matchStore.snapshot("demo"));
  }));

  app.get("/api/matches/:id/balls", wrap(async (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    await catchUp("demo");
    const since = Number(req.query.since ?? 0);
    if (!Number.isFinite(since) || since < 0) {
      return res.status(400).json({ error: "since must be a non-negative integer" });
    }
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

  app.get("/api/matches/:id/history", wrap(async (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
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
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    res.json({ tags: await pitchTags.list("demo") });
  }));

  app.put("/api/matches/:id/pitch-tags/:deliveryIndex", requireAdmin, wrap(async (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    const deliveryIndex = Number(req.params.deliveryIndex);
    const lastIndex = matchStore.demoMatch.deliveries.length - 1;
    if (!Number.isInteger(deliveryIndex) || deliveryIndex < 0 || deliveryIndex > lastIndex) {
      return res.status(400).json({ error: "deliveryIndex must be a stored delivery" });
    }
    const parsed = validateTag(req.body || {});
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const tag = await pitchTags.save("demo", deliveryIndex, parsed, req.user.id);
    hub.broadcastPitchTag("demo", { type: "pitch_tag", matchId: "demo", deliveryIndex, tag });
    res.json({ tag });
  }));

  app.delete("/api/matches/:id/pitch-tags/:deliveryIndex", requireAdmin, wrap(async (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    const deliveryIndex = Number(req.params.deliveryIndex);
    const lastIndex = matchStore.demoMatch.deliveries.length - 1;
    if (!Number.isInteger(deliveryIndex) || deliveryIndex < 0 || deliveryIndex > lastIndex) {
      return res.status(400).json({ error: "deliveryIndex must be a stored delivery" });
    }
    await pitchTags.clear("demo", deliveryIndex);
    hub.broadcastPitchTag("demo", { type: "pitch_tag", matchId: "demo", deliveryIndex, tag: null });
    res.json({ cleared: true, deliveryIndex });
  }));

  app.get("/api/matches/:id/recap", wrap(async (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    await catchUp("demo");
    const since = Number(req.query.since ?? 0);
    if (!Number.isFinite(since) || since < 0) {
      return res.status(400).json({ error: "since must be a non-negative integer" });
    }
    const balls = await matchStore.listBallsSince("demo", 0);
    res.json(recapSince(balls, since, matchStore.demoMatch.targetRuns, matchStore.demoMatch.players));
  }));

  app.post("/api/matches/:id/predictions", requireAuth, wrap(async (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    await catchUp("demo");
    const innings = Number(req.body?.innings);
    const over = Number(req.body?.over);
    const bucket = String(req.body?.bucket || "");
    const placed = await predictions.place({ matchId: "demo", userId: req.user.id, innings, over, bucket });
    if (placed.error) return res.status(placed.status).json({ error: placed.error });
    res.json({ prediction: placed.prediction, open: await predictions.open("demo") });
  }));

  app.get("/api/matches/:id/predictions", requireAuth, wrap(async (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    await catchUp("demo");
    res.json({ open: await predictions.open("demo"), picks: await predictions.listUser("demo", req.user.id) });
  }));

  app.get("/api/matches/:id/leaderboard", wrap(async (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    res.json({ leaderboard: await predictions.leaderboard("demo") });
  }));

  app.get("/api/matches/:id/chat", wrap(async (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    await catchUp("demo");
    res.json({ messages: await chat.list("demo") });
  }));

  app.post("/api/matches/:id/chat", requireAuth, wrap(async (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    await catchUp("demo");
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
    const message = await chat.add("demo", req.user, text);
    hub.broadcastMatchEvent("demo", { type: "chat", matchId: "demo", message });
    res.status(201).json({ message });
  }));
  const askHits = new Map();
  app.post("/api/matches/:id/ask", wrap(async (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    await catchUp("demo");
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
    res.json({ answer: result.answer, suggestions: result.suggestions || [] });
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
      if (matchId !== "demo" || !Number.isFinite(since) || since < 0) {
        ws.close(1008, "matchId and since are required");
        return;
      }
      const client = { ws, matchId, lastSeq: since, replaying: true, queue: [] };
      hub.add(client);
      await catchUp(matchId);
      const missed = await matchStore.listBallsSince(matchId, since);
      const snap = await matchStore.snapshot(matchId);
      const commentaryBySeq = commentary ? await commentary.listMap(matchId, since) : null;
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
