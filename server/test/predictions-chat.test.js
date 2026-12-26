const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { prepareEnv } = require("./helpers");

prepareEnv();

const { openLiveDb, openHistoryDb } = require("../src/db");
const { createHistory } = require("../src/history");
const { loadDemoMatch, createMatchStore } = require("../src/matchStore");
const { createApp } = require("../src/app");
const { teamRuns, isLegalDelivery } = require("../src/scoring");
const { bucketForRuns, scorePick } = require("../src/predictions");

describe("predictions and chat", () => {
  let server;
  let base;
  let matchStore;
  let fanToken;
  let adminToken;

  before(async () => {
    const liveDb = await openLiveDb();
    const history = createHistory(openHistoryDb());
    matchStore = createMatchStore(liveDb, loadDemoMatch(), history);
    const created = createApp({ liveDb, matchStore, history });
    server = created.server;
    await new Promise((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${server.address().port}`;
    fanToken = (
      await fetch(base + "/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "fan@krikbuzz.local", password: "fan-password-1" }),
      }).then((res) => res.json())
    ).token;
    adminToken = (
      await fetch(base + "/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "admin@krikbuzz.local", password: "admin-password-1" }),
      }).then((res) => res.json())
    ).token;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  async function json(path, options) {
    const res = await fetch(base + path, options);
    const body = await res.json();
    return { res, body };
  }

  async function simulate() {
    return json("/api/matches/demo/simulate", {
      method: "POST",
      headers: { authorization: `Bearer ${adminToken}` },
    });
  }

  it("scores exact, adjacent, and missed buckets", () => {
    assert.equal(bucketForRuns(5), "0-5");
    assert.equal(bucketForRuns(6), "6-10");
    assert.equal(bucketForRuns(11), "11+");
    assert.deepEqual(scorePick("6-10", "6-10"), { points: 10, result: "exact" });
    assert.deepEqual(scorePick("0-5", "6-10"), { points: 3, result: "adjacent" });
    assert.deepEqual(scorePick("0-5", "11+"), { points: 0, result: "miss" });
  });

  it("requires auth, locks at over start, and settles the leaderboard", async () => {
    const anon = await json("/api/matches/demo/predictions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ innings: 1, over: 1, bucket: "6-10" }),
    });
    assert.equal(anon.res.status, 401);

    const open = await json("/api/matches/demo/predictions", {
      method: "POST",
      headers: { authorization: `Bearer ${fanToken}`, "content-type": "application/json" },
      body: JSON.stringify({ innings: 1, over: 2, bucket: "0-5" }),
    });
    assert.equal(open.res.status, 200);
    assert.equal(open.body.prediction.over, 2);

    await simulate();

    const locked = await json("/api/matches/demo/predictions", {
      method: "POST",
      headers: { authorization: `Bearer ${fanToken}`, "content-type": "application/json" },
      body: JSON.stringify({ innings: 1, over: 1, bucket: "6-10" }),
    });
    assert.equal(locked.res.status, 409);
    assert.match(locked.body.error, /already started/);

    const updated = await json("/api/matches/demo/predictions", {
      method: "POST",
      headers: { authorization: `Bearer ${fanToken}`, "content-type": "application/json" },
      body: JSON.stringify({ innings: 1, over: 2, bucket: "6-10" }),
    });
    assert.equal(updated.res.status, 200);
    assert.equal(updated.body.prediction.bucket, "6-10");

    while (true) {
      const balls = (await matchStore.listBallsSince("demo", 0))
        .filter((ball) => ball.loopNumber === 1 && ball.delivery.innings === 1 && ball.delivery.overNo === 1);
      const legal = balls.filter((ball) => isLegalDelivery(ball.delivery)).length;
      const last = (await matchStore.snapshot("demo")).lastBall;
      if (legal >= 6 && last.delivery.overNo >= 2) break;
      await simulate();
    }

    const runs = (await matchStore.listBallsSince("demo", 0))
      .filter((ball) => ball.loopNumber === 1 && ball.delivery.innings === 1 && ball.delivery.overNo === 1)
      .reduce((sum, ball) => sum + teamRuns(ball.delivery), 0);
    const actual = bucketForRuns(runs);
    const expected = scorePick("6-10", actual);

    const mine = await json("/api/matches/demo/predictions", {
      headers: { authorization: `Bearer ${fanToken}` },
    });
    const settled = mine.body.picks.find((pick) => pick.over === 2 && pick.innings === 1);
    assert.equal(settled.points, expected.points);
    assert.equal(settled.result, expected.result);

    const board = await json("/api/matches/demo/leaderboard");
    assert.equal(board.res.status, 200);
    assert.equal(board.body.leaderboard[0].name, "Test Fan");
    assert.equal(board.body.leaderboard[0].points, expected.points);
  });

  it("stores approved chat, rate-limits, and rejects moderated text", async () => {
    const anon = await json("/api/matches/demo/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "Hello stands" }),
    });
    assert.equal(anon.res.status, 401);

    const posted = await json("/api/matches/demo/chat", {
      method: "POST",
      headers: { authorization: `Bearer ${fanToken}`, "content-type": "application/json" },
      body: JSON.stringify({ text: "What a chase." }),
    });
    assert.equal(posted.res.status, 201);
    assert.equal(posted.body.message.text, "What a chase.");

    const listed = await json("/api/matches/demo/chat");
    assert.equal(listed.body.messages.at(-1).text, "What a chase.");

    const blocked = await json("/api/matches/demo/chat", {
      method: "POST",
      headers: { authorization: `Bearer ${fanToken}`, "content-type": "application/json" },
      body: JSON.stringify({ text: "you are a shit player" }),
    });
    assert.equal(blocked.res.status, 422);
    assert.match(blocked.body.error, /blocked/);
    const afterBlock = await json("/api/matches/demo/chat");
    assert.equal(afterBlock.body.messages.some((row) => /shit/.test(row.text)), false);

    for (let i = 0; i < 4; i += 1) {
      const ok = await json("/api/matches/demo/chat", {
        method: "POST",
        headers: { authorization: `Bearer ${fanToken}`, "content-type": "application/json" },
        body: JSON.stringify({ text: `Ball watch ${i}` }),
      });
      assert.equal(ok.res.status, 201);
    }
    const limited = await json("/api/matches/demo/chat", {
      method: "POST",
      headers: { authorization: `Bearer ${fanToken}`, "content-type": "application/json" },
      body: JSON.stringify({ text: "One too many" }),
    });
    assert.equal(limited.res.status, 429);
    assert.match(limited.body.error, /5 messages/);
  });
});
