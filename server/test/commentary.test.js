const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { prepareEnv } = require("./helpers");

prepareEnv();
process.env.COMMENTARY_PROVIDER = "fake";

const { openLiveDb, openHistoryDb } = require("../src/db");
const { createHistory } = require("../src/history");
const { loadDemoMatch, createMatchStore } = require("../src/matchStore");
const { createFakeProvider } = require("../src/provider");
const { createCommentary } = require("../src/commentary");
const { createApp } = require("../src/app");
const { fallbackLine } = require("../src/fallback");
const { validateLine } = require("../src/validator");
const { buildFacts } = require("../src/facts");

describe("commentary", () => {
  let liveDb;
  let history;
  let matchStore;
  let provider;
  let commentary;

  before(() => {
    liveDb = openLiveDb();
    history = createHistory(openHistoryDb());
    matchStore = createMatchStore(liveDb, loadDemoMatch(), history);
    provider = createFakeProvider({
      reply: (prompt) => {
        const factLines = prompt.split("\n").filter((line) => line.startsWith("- ")).map((line) => line.slice(2));
        return factLines[0] || "No run.";
      },
    });
    commentary = createCommentary({ liveDb, history, matchStore, provider });
  });

  it("writes a valid line for every ball of the 233-ball replay", async () => {
    const knownNames = matchStore.demoMatch.players.map((player) => player.name);
    for (let i = 0; i < 233; i += 1) {
      const ball = matchStore.emitNextBall("demo");
      await commentary.schedule(ball, null);
      const stored = commentary.get("demo", ball.seq);
      assert.ok(stored?.text);
      assert.equal(validateLine(stored.text, stored.facts, knownNames).ok, true);
    }
  });

  it("records Kohli v Rabada and Kohli v Rashid Khan with bowler wickets", () => {
    const balls = matchStore.listBallsSince("demo", 0);
    const rabada = balls.find((ball) => ball.delivery.striker === "V Kohli" && ball.delivery.bowler === "K Rabada");
    const rashid = balls.find((ball) => ball.delivery.striker === "V Kohli" && ball.delivery.bowler === "Rashid Khan");
    assert.ok(rabada);
    assert.ok(rashid);
    const rabadaFacts = commentary.get("demo", rabada.seq).facts;
    const rashidFacts = commentary.get("demo", rashid.seq).facts;
    const rabadaText = rabadaFacts.facts.map((fact) => fact.text).join(" ");
    const rashidText = rashidFacts.facts.map((fact) => fact.text).join(" ");
    assert.match(rabadaText, /91 balls/);
    assert.match(rabadaText, /131 from 91 balls/);
    assert.match(rabadaText, /dismissed him 5 times/);
    assert.doesNotMatch(rabadaText, /dismissed him 6 times/);
    assert.match(rashidText, /82 balls/);
    assert.match(rashidText, /109 from 82 balls/);
    assert.match(rashidText, /dismissed him 2 times/);
  });

  it("makes no AI calls on a second loop of the same deliveries", async () => {
    const before = provider.calls;
    for (let i = 0; i < 233; i += 1) {
      const ball = matchStore.emitNextBall("demo");
      await commentary.schedule(ball, null);
      const stored = commentary.get("demo", ball.seq);
      assert.equal(stored.source, "cache");
    }
    assert.equal(provider.calls, before);
  });
});

describe("validator and ask", () => {
  it("rejects invented numbers, names and pitching claims", () => {
    const facts = {
      allowedNames: ["V Kohli", "K Rabada"],
      allowedNumbers: ["91", "131", "5"],
    };
    const names = ["V Kohli", "K Rabada", "Rashid Khan"];
    assert.equal(validateLine("V Kohli scored 131 from 91 balls against K Rabada, dismissed 5 times.", facts, names).ok, true);
    assert.equal(validateLine("V Kohli scored 999 from 91 balls against K Rabada.", facts, names).ok, false);
    assert.equal(validateLine("V Kohli scored 999 against K Rabada.", facts, names).ok, false);
    assert.equal(validateLine("V Kohli faced Rashid Khan.", facts, names).ok, false);
    assert.equal(validateLine("V Kohli drove the ball on a good length.", facts, names).ok, false);
  });

  it("fallback lines stay valid", () => {
    const facts = buildFacts({
      delivery: {
        innings: 1,
        overNo: 0,
        striker: "V Kohli",
        nonStriker: "X",
        bowler: "K Rabada",
        runsOffBat: 4,
        extras: 0,
        wides: 0,
        noballs: 0,
        byes: 0,
        legbyes: 0,
        wicketType: null,
      },
      deliveries: [{
        innings: 1,
        overNo: 0,
        striker: "V Kohli",
        nonStriker: "X",
        bowler: "K Rabada",
        battingTeam: "RCB",
        bowlingTeam: "GT",
        runsOffBat: 4,
        extras: 0,
        wides: 0,
        noballs: 0,
        byes: 0,
        legbyes: 0,
        wicketType: null,
      }],
      deliveryIndex: 0,
      history: { batterVsBowler: { balls: 91, runs: 131, bowlerWickets: 5 }, batterAtGround: null, batterByPhase: null, similarChases: null },
      targetRuns: 156,
      previousFactIds: [],
    });
    const line = fallbackLine(facts, 1);
    assert.equal(validateLine(line, facts, ["V Kohli", "K Rabada"]).ok, true);
  });
});

describe("live commentary does not delay the ball", () => {
  let server;
  let base;
  let provider;

  before(async () => {
    const dirDb = openLiveDb();
    const history = createHistory(openHistoryDb());
    const matchStore = createMatchStore(dirDb, loadDemoMatch(), history);
    provider = createFakeProvider({ delayMs: 1500, reply: "slow" });
    const commentary = createCommentary({ liveDb: dirDb, history, matchStore, provider });
    const created = createApp({ liveDb: dirDb, matchStore, history, commentary, provider });
    server = created.server;
    await new Promise((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it("returns the ball before a slow provider finishes", async () => {
    const login = await fetch(base + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "admin@krikbuzz.local", password: "admin-password-1" }),
    }).then((res) => res.json());
    const started = Date.now();
    const response = await fetch(base + "/api/matches/demo/simulate", {
      method: "POST",
      headers: { authorization: `Bearer ${login.token}` },
    });
    const elapsed = Date.now() - started;
    assert.equal(response.status, 200);
    assert.ok(elapsed < 1000, `ball took ${elapsed}ms`);
  });

  it("refuses unrecorded questions", async () => {
    const response = await fetch(base + "/api/matches/demo/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question: "What was the weather and where did the ball pitch?" }),
    });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.match(body.answer, /does not record/i);
  });
});
