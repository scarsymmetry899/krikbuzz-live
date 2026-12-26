const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { prepareEnv } = require("./helpers");

prepareEnv();
process.env.COMMENTARY_PROVIDER = "fake";
process.env.COMMENTARY_PER_MINUTE = "1000";

const { openLiveDb, openHistoryDb } = require("../src/db");
const { createHistory } = require("../src/history");
const { loadDemoMatch, createMatchStore } = require("../src/matchStore");
const { createFakeProvider } = require("../src/provider");
const { createCommentary } = require("../src/commentary");
const { createApp } = require("../src/app");
const { validateLine, validateAiTail, normalizeNumberWords } = require("../src/validator");
const { templatize } = require("../src/placeholders");

function echoTemplate(prompt) {
  const lines = String(prompt).split("\n");
  const index = lines.findIndex((line) => line === "Explanation template:");
  return index >= 0 ? lines[index + 1] : lines[lines.length - 1];
}

describe("commentary", () => {
  let liveDb;
  let history;
  let matchStore;
  let provider;
  let commentary;

  before(async () => {
    liveDb = await openLiveDb();
    history = createHistory(openHistoryDb());
    matchStore = createMatchStore(liveDb, loadDemoMatch(), history);
    provider = createFakeProvider({ reply: echoTemplate });
    commentary = await createCommentary({ liveDb, history, matchStore, provider });
  });

  it("writes a valid explanatory line for every ball of the 233-ball replay", async () => {
    const knownNames = matchStore.demoMatch.players.map((player) => player.name);
    let previousShape = null;
    for (let i = 0; i < 233; i += 1) {
      const ball = await matchStore.emitNextBall("demo");
      await commentary.schedule(ball, null);
      const stored = await commentary.get("demo", ball.seq);
      assert.ok(stored?.text);
      assert.match(stored.text, / to | takes | hits | is out |No run |single|Dot ball|does not score|Two runs|gets a single/);
      assert.equal(validateLine(stored.text, stored.facts, knownNames).ok, true);
      assert.doesNotMatch(stored.text, /\b1 balls\b|\b0 times\b|\bbowls to\b/);
      if (previousShape) assert.notEqual(stored.facts.leadKind, previousShape);
      previousShape = stored.facts.leadKind;
    }
  });

  it("explains Kohli's fifty, the winning six, and head-to-head wickets", () => {
    const fifty = commentary.lineForIndex(192).written.text;
    const win = commentary.lineForIndex(232).written.text;
    const rabada = commentary.lineForIndex(142).facts;
    assert.match(fifty, /Kohli reaches 50/);
    assert.match(win, /win by 5 wickets/);
    assert.match(win, /12 balls left/);
    assert.equal(rabada.h2h.balls, 91);
    assert.equal(rabada.h2h.runs, 131);
    assert.equal(rabada.h2h.bowlerWickets, 5);
    const rashidBall = matchStore.demoMatch.deliveries.findIndex(
      (ball) => ball.striker === "V Kohli" && ball.bowler === "Rashid Khan"
    );
    const rashid = commentary.lineForIndex(rashidBall).facts;
    assert.equal(rashid.h2h.balls, 82);
    assert.equal(rashid.h2h.runs, 109);
    assert.equal(rashid.h2h.bowlerWickets, 2);
  });

  it("makes no AI calls on a second loop after every delivery is AI-worded", async () => {
    for (let i = 0; i < 233; i += 1) await commentary.wordIndex(i);
    const before = provider.calls;
    for (let i = 0; i < 233; i += 1) {
      const ball = await matchStore.emitNextBall("demo");
      await commentary.schedule(ball, null);
      assert.equal((await commentary.get("demo", ball.seq)).source, "cache");
    }
    assert.equal(provider.calls, before);
  });
});

describe("commentary quality", () => {
  it("meets the replay quality measures", async () => {
    const liveDb = await openLiveDb();
    const history = createHistory(openHistoryDb());
    const matchStore = createMatchStore(liveDb, loadDemoMatch(), history);
    const commentary = await createCommentary({ liveDb, history, matchStore, provider: { name: "none" } });
    let historyLinks = 0;
    let rateLines = 0;
    let previousLead = null;
    for (let i = 0; i < 233; i += 1) {
      const { written } = commentary.lineForIndex(i);
      if (written.historyKey) historyLinks += 1;
      if (/required rate/.test(written.text)) rateLines += 1;
      assert.ok(written.text.length <= 220, written.text);
      assert.doesNotMatch(written.text, /1 run leg byes|after 0\.\d overs|moves from|IPL and men's T20|so .+, so /);
      const lead = written.leadKind;
      if (previousLead) assert.notEqual(lead, previousLead);
      previousLead = lead;
    }
    const historyShare = historyLinks / 233;
    const rateShare = rateLines / 233;
    assert.ok(historyShare >= 0.25 && historyShare <= 0.4, `history share ${historyShare}`);
    assert.ok(rateShare <= 0.25, `rate share ${rateShare}`);
  });

  it("does not call a boundary slow and varies the stock leads", async () => {
    const liveDb = await openLiveDb();
    const history = createHistory(openHistoryDb());
    const matchStore = createMatchStore(liveDb, loadDemoMatch(), history);
    const commentary = await createCommentary({ liveDb, history, matchStore, provider: { name: "none" } });
    let singles = 0;
    let dots = 0;
    let began = 0;
    for (const ballNo of [161, 180, 184, 200, 207, 212, 217]) {
      const text = commentary.lineForIndex(ballNo - 1).written.text;
      assert.doesNotMatch(text, /less than a run a ball/);
      assert.match(text, /required rate|chase still needs/);
    }
    const halfway = commentary.lineForIndex(184).written.text;
    assert.match(halfway, /Before today, in \d+ similar IPL chases/);
    for (let i = 0; i < 233; i += 1) {
      const text = commentary.lineForIndex(i).written.text;
      if (/, 1 run\./.test(text)) singles += 1;
      if (/, no run\./.test(text)) dots += 1;
      if (/under the 7\.8 an over they began with/.test(text)) began += 1;
    }
    assert.ok(singles < 40, `single leads ${singles}`);
    assert.ok(dots < 30, `dot leads ${dots}`);
    assert.equal(began, 0);
  });
});

describe("validator", () => {
  const facts = {
    allowedNames: ["V Kohli", "K Rabada", "Royal Challengers Bengaluru"],
    allowedNumbers: ["91", "131", "5"],
    bindings: [
      {
        id: "batter",
        text: "V Kohli scored 131 from 91 balls",
        names: ["V Kohli"],
        numbers: ["131", "91"],
      },
      {
        id: "bowler",
        text: "K Rabada dismissed him 5 times",
        names: ["K Rabada"],
        numbers: ["5"],
      },
    ],
  };
  const names = ["V Kohli", "K Rabada", "Rashid Khan"];

  it("rejects surname-only names, number words, and swapped figures", () => {
    assert.equal(validateLine("V Kohli scored 131 from 91 balls against K Rabada.", facts, names).ok, true);
    assert.equal(validateLine("Rabada scored 131 from 91 balls.", facts, names).ok, false);
    assert.equal(validateLine("Rashid faced V Kohli.", facts, names).ok, false);
    assert.equal(validateLine("V Kohli scored five hundred runs.", facts, names).ok, false);
    assert.equal(normalizeNumberWords("five hundred").includes("500"), true);
    assert.equal(validateLine("V Kohli scored 91 from 131 balls against K Rabada.", facts, names).ok, false);
    assert.equal(validateLine("K Rabada scored 131 from 91 balls against V Kohli.", facts, names).ok, false);
    assert.equal(validateLine("V Kohli drove the ball on a good length.", facts, names).ok, false);
    assert.equal(validateLine("The baseline score is fine for V Kohli.", facts, names).ok, true);
  });

  it("rejects the Gemini lines that slipped past digit checks", () => {
    const ball = {
      ...facts,
      batterRunsBefore: 4,
      eventKind: "four",
      dotsInARow: 0,
      score: { wickets: 3 },
      allowedNumbers: ["91", "131", "5", "4", "1", "0", "6"],
    };
    assert.equal(validateLine("Sindhu is zero from one ball.", { ...ball, allowedNumbers: ["4"] }, names).ok, false);
    assert.equal(validateLine("Sundar is four from six balls.", { ...ball, allowedNumbers: ["12", "8"] }, names).ok, false);
    assert.equal(validateLine("The over yielded six runs.", { ...ball, allowedNumbers: ["4"] }, names).ok, false);
    assert.equal(validateLine("Mumbai need 40 from 30 balls.", ball, names).ok, false);
    assert.equal(validateLine("Mumbai Indians need 40 from 30 balls.", ball, names).ok, false);
    assert.equal(validateLine("The stand is {STAND_RUNS} from 8 balls.", ball, names).ok, false);
    assert.equal(validateLine("Kohli is off the mark.", ball, names).ok, false);
    assert.equal(validateLine("Two dots in a row.", ball, names).ok, false);
    assert.equal(validateLine("Before today, in T20 cricket, Kohli scored 131.", ball, names).ok, false);
    assert.equal(validateLine("V Kohli scored 131 from 91 balls against K Rabada.", ball, names).ok, true);
  });

  it("rejects the ten Gemini tails that changed numbers, names, or partnership wording", () => {
    const facts = {
      allowedNames: ["B Sai Sudharsan", "JC Buttler", "Washington Sundar", "N Sindhu", "Gujarat Titans", "K Rabada", "Rasikh Salam"],
      allowedNumbers: ["0", "1", "2", "4", "8", "12", "14", "17", "29", "36", "45"],
      bindings: [],
      batterRunsBefore: 8,
      dotsInARow: 0,
      score: { wickets: 2 },
    };
    const known = facts.allowedNames;
    const cases = [
      ["Sudharsan is 8 from 4 balls.", "Opening. Sudharsan is zero from zero balls."],
      ["That over has 4 runs so far.", "Opening. That over has zero runs so far."],
      ["The powerplay ends with Gujarat on 45 for 2.", "Opening. The powerplay ends with Sindhu on 45 for 2."],
      ["That ends the stand at 29.", "Opening. That ends attendance at 29."],
      ["Buttler is 14 from 17 balls.", "Opening. Buttler is zero from one balls."],
      ["2 dots in this over.", "Opening. dot in this over."],
      ["Sundar is 8 from 12 balls.", "Opening. Sundar is one from two balls."],
      ["Sundar is 36 from 29 balls.", "Opening. Sundar is four from one ball."],
      ["Rabada takes 1 run off Sudharsan. Sudharsan is 1 from 2 balls.", "Opening. Rabada takes 1 run off Salam. Salam is 1 from 2 balls."],
      ["2 dots in this over.", "Opening. dots in this over."],
    ];
    for (const [codeTail, bad] of cases) {
      const codeLine = `Opening. ${codeTail}`;
      const checked = validateAiTail(bad, codeLine, facts, known, []);
      assert.equal(checked.ok, false, bad);
    }
    assert.equal(validateAiTail("Opening. Sudharsan is 8 from 4 balls.", "Opening. Sudharsan is 8 from 4 balls.", facts, known, []).ok, true);
  });

  it("keeps placeholders so a rephrase cannot change a number", () => {
    const packed = templatize("K Rabada to V Kohli, four.", ["K Rabada", "V Kohli"]);
    assert.match(packed.template, /\{P\d+\}/);
    assert.doesNotMatch(packed.template, /Rabada|Kohli/);
  });
});

describe("fallback is not cached", () => {
  it("retries AI on a later loop when the first line was only a fallback", async () => {
    process.env.LIVE_DB_PATH = require("path").join(require("os").tmpdir(), `krikbuzz-fallback-${Date.now()}.sqlite`);
    const liveDb = await openLiveDb();
    const history = createHistory(openHistoryDb());
    const matchStore = createMatchStore(liveDb, loadDemoMatch(), history);
    const provider = createFakeProvider({ fail: true });
    await liveDb.prepare("DELETE FROM commentary_cache").run();
    const commentary = await createCommentary({ liveDb, history, matchStore, provider });
    const ball = await matchStore.emitNextBall("demo");
    await commentary.schedule(ball, null);
    assert.equal((await commentary.get("demo", ball.seq)).source, "fallback");
    const cached = await liveDb.prepare("SELECT source FROM commentary_cache WHERE delivery_index = 0").get();
    assert.equal(cached, undefined);
    const calls = provider.calls;
    for (let i = 1; i < 233; i += 1) await matchStore.emitNextBall("demo");
    const loop2 = await matchStore.emitNextBall("demo");
    await commentary.schedule(loop2, null);
    await commentary.wordIndex(loop2.deliveryIndex);
    assert.ok(provider.calls > calls);
    assert.equal((await commentary.get("demo", loop2.seq)).source, "fallback");
  });
});

describe("live commentary does not delay the ball", () => {
  let server;
  let base;

  before(async () => {
    const dirDb = await openLiveDb();
    const history = createHistory(openHistoryDb());
    const matchStore = createMatchStore(dirDb, loadDemoMatch(), history);
    const provider = createFakeProvider({ delayMs: 1500, reply: echoTemplate });
    const commentary = await createCommentary({ liveDb: dirDb, history, matchStore, provider });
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
});
