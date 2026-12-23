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

function createApp({ liveDb, matchStore, history, commentary, provider }) {
  const app = express();
  const hub = createHub();
  const pitchTags = createPitchTagStore(liveDb);
  app.use(express.json({ limit: "32kb" }));

  const findUserByEmail = liveDb.prepare("SELECT * FROM users WHERE email = ?");
  const findUserById = liveDb.prepare("SELECT * FROM users WHERE id = ?");
  const insertUser = liveDb.prepare(`
    INSERT INTO users (email, name, password_hash, role, created_at)
    VALUES (?, ?, ?, 'fan', ?)
  `);

  function authOptional(req, _res, next) {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;
    const payload = token ? readToken(token, config.tokenSecret) : null;
    req.user = payload ? findUserById.get(payload.sub) : null;
    next();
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
    res.json({ status: "ok" });
  });

  app.post("/api/auth/signup", (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const name = String(req.body?.name || "").trim();
    if (!email || !password || !name) {
      return res.status(400).json({ error: "email, password and name are required" });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: "password must be at least 8 characters" });
    }
    if (findUserByEmail.get(email)) {
      return res.status(409).json({ error: "email already registered" });
    }
    const info = insertUser.run(email, name, hashPassword(password), new Date().toISOString());
    const user = findUserById.get(info.lastInsertRowid);
    res.status(201).json({ token: issueToken(user), user: publicUser(user) });
  });

  app.post("/api/auth/login", (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    const user = findUserByEmail.get(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: "invalid email or password" });
    }
    res.json({ token: issueToken(user), user: publicUser(user) });
  });

  app.get("/api/auth/me", requireAuth, (req, res) => {
    res.json({ user: publicUser(req.user) });
  });

  app.get("/api/matches", (_req, res) => {
    const snap = matchStore.snapshot("demo");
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
  });

  app.get("/api/matches/:id", (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    res.json(matchStore.snapshot("demo"));
  });

  app.get("/api/matches/:id/balls", (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    const since = Number(req.query.since ?? 0);
    if (!Number.isFinite(since) || since < 0) {
      return res.status(400).json({ error: "since must be a non-negative integer" });
    }
    const balls = matchStore.listBallsSince("demo", since).map((ball) => {
      const withCommentary = commentary ? commentary.attach(ball) : ball;
      const tag = pitchTags.get("demo", ball.deliveryIndex);
      return tag ? { ...withCommentary, pitchTag: tag } : withCommentary;
    });
    const snap = matchStore.snapshot("demo");
    res.json({
      balls,
      oldestSeq: snap.oldestSeq,
      lastSeq: snap.lastSeq,
    });
  });

  app.get("/api/matches/:id/history", (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    const snap = matchStore.snapshot("demo");
    if (!snap.lastBall) {
      return res.json({ history: null, meta: history.meta });
    }
    res.json({ history: snap.lastBall.history, meta: history.meta });
  });

  app.post("/api/matches/:id/simulate", requireAdmin, (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    const ball = matchStore.emitNextBall("demo");
    hub.broadcastBall("demo", ball);
    if (commentary) commentary.schedule(ball, hub);
    res.json({ ball });
  });

  app.get("/api/matches/:id/pitch-tags", requireAuth, (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    res.json({ tags: pitchTags.list("demo") });
  });

  app.put("/api/matches/:id/pitch-tags/:deliveryIndex", requireAdmin, (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    const deliveryIndex = Number(req.params.deliveryIndex);
    const lastIndex = matchStore.demoMatch.deliveries.length - 1;
    if (!Number.isInteger(deliveryIndex) || deliveryIndex < 0 || deliveryIndex > lastIndex) {
      return res.status(400).json({ error: "deliveryIndex must be a stored delivery" });
    }
    const parsed = validateTag(req.body || {});
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const tag = pitchTags.save("demo", deliveryIndex, parsed, req.user.id);
    hub.broadcastPitchTag("demo", { type: "pitch_tag", matchId: "demo", deliveryIndex, tag });
    res.json({ tag });
  });

  app.delete("/api/matches/:id/pitch-tags/:deliveryIndex", requireAdmin, (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    const deliveryIndex = Number(req.params.deliveryIndex);
    const lastIndex = matchStore.demoMatch.deliveries.length - 1;
    if (!Number.isInteger(deliveryIndex) || deliveryIndex < 0 || deliveryIndex > lastIndex) {
      return res.status(400).json({ error: "deliveryIndex must be a stored delivery" });
    }
    pitchTags.clear("demo", deliveryIndex);
    hub.broadcastPitchTag("demo", { type: "pitch_tag", matchId: "demo", deliveryIndex, tag: null });
    res.json({ cleared: true, deliveryIndex });
  });

  app.get("/api/matches/:id/recap", (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    const since = Number(req.query.since ?? 0);
    if (!Number.isFinite(since) || since < 0) {
      return res.status(400).json({ error: "since must be a non-negative integer" });
    }
    const balls = matchStore.listBallsSince("demo", 0);
    res.json(recapSince(balls, since, matchStore.demoMatch.targetRuns, matchStore.demoMatch.players));
  });

  // Later stages: predictions, chat, ask. Documented as not built.
  app.post("/api/matches/:id/predictions", (_req, res) => {
    res.status(501).json({ error: "Predictions are not built in this stage" });
  });
  app.get("/api/matches/:id/leaderboard", (_req, res) => {
    res.status(501).json({ error: "Leaderboard is not built in this stage" });
  });
  app.post("/api/matches/:id/chat", (_req, res) => {
    res.status(501).json({ error: "Chat is not built in this stage" });
  });
  const askHits = new Map();
  app.post("/api/matches/:id/ask", async (req, res) => {
    if (req.params.id !== "demo") return res.status(404).json({ error: "match not found" });
    authOptional(req, res, async () => {
      const key = req.user ? `user:${req.user.id}` : `ip:${req.ip}`;
      const now = Date.now();
      const hits = (askHits.get(key) || []).filter((time) => now - time < 60000);
      if (hits.length >= config.askPerMinute) {
        return res.status(429).json({ error: "Too many questions. Try again shortly." });
      }
      hits.push(now);
      askHits.set(key, hits);
      const question = String(req.body?.question || "");
      const snap = matchStore.snapshot("demo");
      const historyRow = snap.lastBall?.history || null;
      const knownNames = matchStore.demoMatch.players.map((player) => player.name);
      const deliveries = snap.lastBall
        ? matchStore.loopDeliveriesUntil("demo", snap.lastBall.loopNumber, snap.lastBall.seq).map((ball) => ball.delivery)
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
        pitchTag: lastIndex == null ? null : pitchTags.get("demo", lastIndex),
      });
      res.json({ answer: result.answer, suggestions: result.suggestions || [] });
    });
  });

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

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: "/ws" });

  wss.on("connection", (ws, req) => {
    const url = new URL(req.url, "http://localhost");
    const matchId = url.searchParams.get("matchId");
    const since = Number(url.searchParams.get("since") ?? 0);
    if (matchId !== "demo" || !Number.isFinite(since) || since < 0) {
      ws.close(1008, "matchId and since are required");
      return;
    }
    const client = { ws, matchId, lastSeq: since, replaying: true, queue: [] };
    hub.add(client);
    const missed = matchStore.listBallsSince(matchId, since);
    hub.send(client, {
      type: "hello",
      matchId,
      since,
      lastSeq: matchStore.snapshot(matchId).lastSeq,
    });
    hub.replayThenLive(client, missed, (seq) => (commentary ? commentary.get(matchId, seq) : null));
    ws.on("close", () => hub.remove(client));
    ws.on("error", () => hub.remove(client));
  });

  return { app, server, hub, wss, pitchTags };
}

module.exports = { createApp };
