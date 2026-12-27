const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { prepareEnv } = require("./helpers");

prepareEnv();
process.env.ASK_PER_MINUTE = "1000";

const { openLiveDb, openHistoryDb } = require("../src/db");
const { createHistory } = require("../src/history");
const { loadDemoMatch, createMatchStore } = require("../src/matchStore");
const { createApp } = require("../src/app");
const { createFakeProvider } = require("../src/provider");
const { createLiveFeed } = require("../src/liveFeed");
const { answerQuestion } = require("../src/ask");
const { answerLiveQuestion, liveFacts } = require("../src/liveMatch");
const { extractJson, createAiInsights, CACHE_TTL_MS } = require("../src/aiInsights");

function fixture(name) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8"));
}

function geminiInsightsReply() {
  return JSON.stringify({
    headline: "The chase is being shaped by the set batters.",
    momentum: { team: "Royal Challengers Bengaluru", summary: "The batting side is keeping the rate in check." },
    winProbability: {
      teamA: { name: "Gujarat Titans", pct: 42 },
      teamB: { name: "Royal Challengers Bengaluru", pct: 58 },
      note: "Grounded in the current score.",
    },
    nextOverProjection: { bucket: "6-10", label: "Next over", rationale: "A mixed over is the most likely range." },
    tacticalKeys: ["Protect the set batter.", "Use the quieter bowler at the other end."],
  });
}

describe("ask Gemini wiring", () => {
  it("keeps deterministic score answers and calls Gemini for tactical questions", async () => {
    const provider = createFakeProvider({ reply: "Kohli is controlling the chase by targeting the shorter boundary." });
    const demo = loadDemoMatch();
    const snap = {
      lastBall: { delivery: demo.deliveries[20], deliveryIndex: 20 },
      score: { battingTeam: "Gujarat Titans", bowlingTeam: "Royal Challengers Bengaluru", runs: 30, wickets: 1, overs: "3.3", legalBalls: 21, runRate: 8.18 },
      currentInnings: 1,
      teams: demo.teams,
      venue: demo.venue,
    };
    const score = await answerQuestion({
      question: "What is the score?",
      snap,
      provider,
      deliveries: demo.deliveries.slice(0, 21),
      players: demo.players,
      teams: demo.teams,
      ground: demo.ground,
      historyApi: { pair() { return null; }, atGround() { return null; }, byPhase() { return null; } },
      targetRuns: demo.targetRuns,
    });
    assert.equal(score.source, "code");
    assert.match(score.answer, /30 for 1/);
    assert.equal(provider.calls, 0);

    const tactical = await answerQuestion({
      question: "Why is this matchup important and what should the batting side change?",
      snap,
      provider,
      deliveries: demo.deliveries.slice(0, 21),
      players: demo.players,
      teams: demo.teams,
      ground: demo.ground,
      historyApi: { pair() { return null; }, atGround() { return null; }, byPhase() { return null; } },
      targetRuns: demo.targetRuns,
    });
    assert.equal(tactical.source, "gemini");
    assert.equal(tactical.kind, "ai");
    assert.match(tactical.answer, /Kohli is controlling/);
    assert.equal(provider.calls, 1);
    assert.equal(provider.lastOptions.maxOutputTokens, 320);
    assert.equal(provider.lastOptions.temperature, 0.45);
    assert.match(provider.lastPrompt, /sharp, grounded cricket analyst/);
    assert.match(provider.lastPrompt, /2-3 concise sentences/);
    assert.doesNotMatch(provider.lastPrompt, /I cannot suggest|If the facts cannot support/);
  });

  it("calls Gemini for every live or upcoming question and returns gemini on success", async () => {
    const snapshot = {
      label: "IND v SL",
      teams: ["India", "Sri Lanka"],
      venue: "Wankhede Stadium, Mumbai",
      status: "scheduled",
      summary: "Starts later",
      score: { battingTeam: "India", bowlingTeam: "Sri Lanka", runs: 0, wickets: 0, overs: "0.0" },
      current: {},
      squads: [{ team: "India", players: [{ name: "Suryakumar Yadav" }] }],
      startDate: "2026-12-27T14:00:00Z",
      preMatchNote: "The first ball has not been bowled yet.",
      innings: [],
    };
    const facts = liveFacts(snapshot, []);
    assert.deepEqual(facts.teams, ["India", "Sri Lanka"]);
    assert.equal(facts.status, "scheduled");
    assert.ok(facts.squads.length);
    assert.equal(facts.startTime, snapshot.startDate);

    const provider = createFakeProvider({ reply: "India should look to Suryakumar in the powerplay." });
    const result = await answerLiveQuestion({
      question: "What is the key matchup and how should India approach the powerplay?",
      snapshot,
      balls: [],
      provider,
    });
    assert.equal(result.source, "gemini");
    assert.match(result.answer, /Suryakumar/);
    assert.equal(provider.lastOptions.maxOutputTokens, 320);
    assert.match(provider.lastPrompt, /sharp, grounded cricket analyst/);
    assert.match(provider.lastPrompt, /2-3 concise sentences/);
    assert.doesNotMatch(provider.lastPrompt, /If the facts cannot support a better answer/);
    assert.doesNotMatch(provider.lastPrompt, /has not started/);

    const failing = createFakeProvider({ fail: true });
    const fallback = await answerLiveQuestion({
      question: "When does the match start?",
      snapshot,
      balls: [],
      provider: failing,
    });
    assert.equal(fallback.source, "code");
    assert.ok(fallback.answer);
  });
});

describe("ai insights API", () => {
  let server;
  let base;
  let matchStore;
  let provider;

  before(async () => {
    const header = fixture("espn-header.json");
    const summaries = {
      "24198:1525672": fixture("espn-sa-eng-summary.json"),
      "24286:1529240": fixture("espn-ind-sl-summary.json"),
    };
    const pbps = {
      "24198:1525672": fixture("espn-sa-eng-pbp.json"),
      "24286:1529240": fixture("espn-ind-sl-pbp.json"),
    };
    const liveFeed = createLiveFeed({
      fetchJson: async (url) => {
        if (url.includes("/scoreboard/header")) return header;
        const summary = /cricket\/([^/]+)\/summary\?event=([^&]+)/.exec(url);
        if (summary) return summaries[`${summary[1]}:${summary[2]}`];
        const pbp = /cricket\/([^/]+)\/playbyplay\?event=([^&]+)/.exec(url);
        if (pbp) return pbps[`${pbp[1]}:${pbp[2]}`];
        throw new Error(`unexpected url ${url}`);
      },
    });
    const liveDb = await openLiveDb();
    const history = createHistory(openHistoryDb());
    matchStore = createMatchStore(liveDb, loadDemoMatch(), history);
    provider = createFakeProvider({
      reply: (prompt, options) => {
        if (options?.responseMimeType === "application/json") return geminiInsightsReply();
        return "Gemini tactical answer from the live facts.";
      },
    });
    const created = createApp({ liveDb, matchStore, history, liveFeed, provider });
    server = created.server;
    await new Promise((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  function assertInsights(body) {
    assert.equal(typeof body.headline, "string");
    assert.equal(typeof body.momentum?.team, "string");
    assert.equal(typeof body.winProbability?.teamA?.pct, "number");
    assert.equal(body.winProbability.teamA.pct + body.winProbability.teamB.pct, 100);
    assert.ok(["0-5", "6-10", "11+"].includes(body.nextOverProjection.bucket));
    assert.ok(Array.isArray(body.tacticalKeys));
    assert.ok(body.tacticalKeys.length >= 2);
    assert.ok(body.source === "gemini" || body.source === "fallback");
    assert.ok(body.generatedAt);
  }

  it("returns structured Gemini insights for demo, live, and scheduled matches", async () => {
    while ((await matchStore.snapshot("demo")).lastSeq < 12) {
      await matchStore.emitNextBall("demo");
    }
    const demo = await fetch(`${base}/api/matches/demo/ai-insights`).then((res) => res.json());
    assertInsights(demo);
    assert.equal(demo.source, "gemini");

    const live = await fetch(`${base}/api/matches/${encodeURIComponent("espn:24198:1525672")}/ai-insights`).then((res) => res.json());
    assertInsights(live);
    assert.equal(live.source, "gemini");

    const scheduled = await fetch(`${base}/api/matches/${encodeURIComponent("espn:24286:1529240")}/ai-insights?refresh=1`).then((res) => res.json());
    assertInsights(scheduled);
    assert.equal(scheduled.source, "gemini");
  });

  it("includes ask source for demo and live questions", async () => {
    const demoAsk = await fetch(`${base}/api/matches/demo/ask`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question: "Why should the bowling side change the plan?" }),
    }).then((res) => res.json());
    assert.equal(demoAsk.source, "gemini");
    assert.match(demoAsk.answer, /Gemini tactical answer/);

    const liveAsk = await fetch(`${base}/api/matches/${encodeURIComponent("espn:24198:1525672")}/ask`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question: "How is this matchup developing?" }),
    }).then((res) => res.json());
    assert.equal(liveAsk.source, "gemini");
  });
});

describe("ai insights fallback", () => {
  let server;
  let base;

  before(async () => {
    const liveDb = await openLiveDb();
    const history = createHistory(openHistoryDb());
    const matchStore = createMatchStore(liveDb, loadDemoMatch(), history);
    const created = createApp({ liveDb, matchStore, history, provider: { name: "none" } });
    server = created.server;
    await new Promise((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it("falls back to a match snapshot when Gemini is unconfigured", async () => {
    const body = await fetch(`${base}/api/matches/demo/ai-insights`).then((res) => res.json());
    assert.equal(body.source, "fallback");
    assert.equal(body.winProbability.teamA.pct + body.winProbability.teamB.pct, 100);
    assert.ok(body.headline);
  });

  it("extracts JSON even when Gemini wraps it in prose", () => {
    const parsed = extractJson('Here you go:\n{"headline":"Hold the line"}\nThanks');
    assert.equal(parsed.headline, "Hold the line");
  });
});

describe("ai insights cache", () => {
  const snapshot = {
    lastSeq: 12,
    teams: ["Gujarat Titans", "Royal Challengers Bengaluru"],
    status: "live",
    score: { battingTeam: "Gujarat Titans", bowlingTeam: "Royal Challengers Bengaluru", runs: 40, wickets: 1, overs: "5.0", runRate: 8 },
    current: { striker: "Shubman Gill", bowler: "K Rabada" },
  };

  it("keys the cache by matchId with a 60-second TTL and keeps last good Gemini on 429", async () => {
    assert.equal(CACHE_TTL_MS, 60_000);
    let calls = 0;
    const provider = {
      name: "fake",
      async complete() {
        calls += 1;
        if (calls === 1) return geminiInsightsReply();
        const error = new Error("gemini 429");
        error.status = 429;
        throw error;
      },
    };
    const insights = createAiInsights({ provider });
    const first = await insights.getInsights({ matchId: "demo", snapshot, balls: [], extras: { deliveries: [] } });
    assert.equal(first.source, "gemini");
    assert.equal(calls, 1);

    const nextBall = await insights.getInsights({
      matchId: "demo",
      snapshot: { ...snapshot, lastSeq: 13 },
      balls: [],
      extras: { deliveries: [] },
    });
    assert.equal(nextBall.source, "gemini");
    assert.equal(nextBall.headline, first.headline);
    assert.equal(calls, 1);

    const kept = await insights.getInsights({
      matchId: "demo",
      snapshot: { ...snapshot, lastSeq: 14 },
      balls: [],
      refresh: true,
      extras: { deliveries: [] },
    });
    assert.equal(calls, 2);
    assert.equal(kept.source, "gemini");
    assert.equal(kept.headline, first.headline);
  });
});
