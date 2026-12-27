const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { prepareEnv } = require("./helpers");

prepareEnv();

const { openLiveDb, openHistoryDb } = require("../src/db");
const { createHistory } = require("../src/history");
const { loadDemoMatch, createMatchStore } = require("../src/matchStore");
const { createCommentary } = require("../src/commentary");
const { createPitchTagStore } = require("../src/pitchTags");
const { createApp } = require("../src/app");

function instrument(liveDb) {
  const counts = { queries: 0, statements: [] };
  const original = liveDb.prepare.bind(liveDb);
  liveDb.prepare = (sql) => {
    const stmt = original(sql);
    const track = (method) => async (...args) => {
      counts.queries += 1;
      counts.statements.push(String(sql).replace(/\s+/g, " ").trim());
      return stmt[method](...args);
    };
    return { get: track("get"), all: track("all"), run: track("run") };
  };
  return counts;
}

describe("batched ball reads", () => {
  let liveDb;
  let matchStore;
  let commentary;
  let pitchTags;
  let server;
  let base;
  let counts;

  before(async () => {
    liveDb = await openLiveDb();
    counts = instrument(liveDb);
    const history = createHistory(openHistoryDb());
    matchStore = createMatchStore(liveDb, loadDemoMatch(), history);
    commentary = await createCommentary({
      liveDb,
      history,
      matchStore,
      provider: { name: "none" },
    });
    pitchTags = createPitchTagStore(liveDb);
    const created = createApp({ liveDb, matchStore, history, commentary });
    server = created.server;
    await new Promise((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${server.address().port}`;

    const user = await liveDb.prepare("SELECT * FROM users WHERE email = ?").get("fan@krikbuzz.local");
    for (let i = 0; i < 24; i += 1) {
      const ball = await matchStore.emitNextBall("demo");
      await commentary.schedule(ball, null);
    }
    await pitchTags.save("demo", 5, { lengthZone: "good", lineZone: "off", x: 0.4, y: 0.5 }, user.id);
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await liveDb.close();
  });

  it("loads commentary and pitch tags for many balls without per-ball queries", async () => {
    const stored = await matchStore.listBallsSince("demo", 0);
    assert.equal(stored.length, 24);

    const beforeAttach = counts.queries;
    const attached = await commentary.attachMany("demo", stored, 0);
    const tags = await pitchTags.listMap("demo");
    const used = counts.queries - beforeAttach;
    assert.equal(used, 2);
    assert.equal(attached.length, 24);
    assert.ok(attached.every((ball) => ball.commentary?.text));
    assert.equal(tags.get(5).lineZone, "off");

    for (const ball of stored) {
      const single = await commentary.attach(ball);
      const batched = attached.find((row) => row.seq === ball.seq);
      assert.equal(batched.commentary.text, single.commentary.text);
      assert.equal(batched.commentary.source, single.commentary.source);
    }
  });

  it("GET /api/matches/demo/balls attaches commentary and tags in a handful of queries", async () => {
    const before = counts.queries;
    const body = await fetch(base + "/api/matches/demo/balls?since=0").then((res) => res.json());
    const used = counts.queries - before;
    assert.equal(body.balls.length, 24);
    assert.ok(body.balls.every((ball) => ball.commentary?.text));
    const tagged = body.balls.find((ball) => ball.deliveryIndex === 5);
    assert.equal(tagged.pitchTag.lengthZone, "good");
    assert.ok(used < 12, `expected batched reads, got ${used} queries`);
  });
});
