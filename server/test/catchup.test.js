const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { prepareEnv } = require("./helpers");

prepareEnv();
process.env.CATCH_UP_ENABLED = "true";
process.env.SIMULATOR_INTERVAL_MS = "3000";
process.env.CATCH_UP_MAX_BALLS = "20";

const { openLiveDb, openHistoryDb, openHistoryDbAsync } = require("../src/db");
const { createHistory } = require("../src/history");
const { loadDemoMatch, createMatchStore } = require("../src/matchStore");
const { createCommentary } = require("../src/commentary");
const { createApp } = require("../src/app");
const { createCatchUp } = require("../src/catchUp");
const { openHistoryWithSqlJs } = require("../src/historySqlJs");
const path = require("path");

describe("request-driven match catch-up", () => {
  let liveDb;
  let matchStore;
  let server;
  let base;
  let catchUpMatch;

  before(async () => {
    liveDb = await openLiveDb();
    const history = createHistory(openHistoryDb());
    matchStore = createMatchStore(liveDb, loadDemoMatch(), history);
    const commentary = await createCommentary({
      liveDb,
      history,
      matchStore,
      provider: { name: "none" },
    });
    const created = {};
    const catchUp = createCatchUp({
      liveDb,
      matchStore,
      commentary,
      getHub: () => created.hub,
      settleAndBroadcast: (ball) => created.settleAndBroadcast(ball),
    });
    catchUpMatch = catchUp.catchUpMatch;
    Object.assign(
      created,
      createApp({
        liveDb,
        matchStore,
        history,
        commentary,
        provider: { name: "none" },
        catchUpMatch,
      })
    );
    server = created.server;
    await new Promise((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await liveDb.close();
  });

  it("emits the first ball on the opening request and then waits for the interval", async () => {
    const first = await fetch(base + "/api/matches/demo").then((res) => res.json());
    assert.equal(first.lastSeq, 1);
    const again = await fetch(base + "/api/matches/demo/balls?since=0").then((res) => res.json());
    assert.equal(again.lastSeq, 1);
    assert.equal(again.balls.length, 1);
    assert.ok(again.balls[0].commentary?.text);
  });

  it("advances balls that are due from the last stored created_at, capped per request", async () => {
    const before = await matchStore.snapshot("demo");
    await liveDb
      .prepare("UPDATE balls SET created_at = ? WHERE match_id = ? AND seq = ?")
      .run(new Date(Date.now() - 12000).toISOString(), "demo", before.lastSeq);
    const emitted = await catchUpMatch("demo");
    assert.equal(emitted.length, 4);
    const after = await matchStore.snapshot("demo");
    assert.equal(after.lastSeq, before.lastSeq + 4);

    await liveDb
      .prepare("UPDATE balls SET created_at = ? WHERE match_id = ? AND seq = ?")
      .run(new Date(Date.now() - 120000).toISOString(), "demo", after.lastSeq);
    const capped = await catchUpMatch("demo");
    assert.equal(capped.length, 20);
  });
});

describe("history sqlite fallback", () => {
  it("reads Kohli figures through the sql.js adapter", async () => {
    const db = await openHistoryWithSqlJs(path.resolve(__dirname, "../../data/history.sqlite"));
    const history = createHistory(db);
    const row = history.pair("ba607b88", "e62dd25d");
    assert.equal(row.balls, 91);
    assert.equal(row.runs, 131);
    db.close();
  });

  it("opens history through the async fallback helper", async () => {
    const db = await openHistoryDbAsync();
    const history = createHistory(db);
    assert.ok(history.meta.cutoff);
    if (db.close) db.close();
  });
});
