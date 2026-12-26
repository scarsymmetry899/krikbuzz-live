const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { WebSocket } = require("ws");
const { prepareEnv } = require("./helpers");

prepareEnv();

const { openLiveDb, openHistoryDb } = require("../src/db");
const { createHistory } = require("../src/history");
const { loadDemoMatch, createMatchStore } = require("../src/matchStore");
const { createApp } = require("../src/app");

function waitFor(ws, predicate, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
    const onMessage = (raw) => {
      const msg = JSON.parse(raw.toString());
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.off("message", onMessage);
        resolve(msg);
      }
    };
    ws.on("message", onMessage);
  });
}

describe("websocket reconnect", () => {
  let server;
  let port;
  let matchStore;
  let hub;

  before(async () => {
    const liveDb = await openLiveDb();
    const history = createHistory(openHistoryDb());
    matchStore = createMatchStore(liveDb, loadDemoMatch(), history);
    const created = createApp({ liveDb, matchStore, history });
    hub = created.hub;
    server = created.server;
    await new Promise((resolve) => server.listen(0, resolve));
    port = server.address().port;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it("replays missed balls in order, then live balls, with no gaps or duplicates", async () => {
    const first = [];
    for (let i = 0; i < 5; i += 1) {
      const ball = await matchStore.emitNextBall("demo");
      hub.broadcastBall("demo", ball);
      first.push(ball.seq);
    }

    const received = [];
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=2`);
    ws.on("message", (raw) => received.push(JSON.parse(raw.toString())));
    await waitFor(ws, (msg) => msg.type === "caught_up");

    // A ball that arrives after catch-up must follow the replayed ones.
    const live = await matchStore.emitNextBall("demo");
    hub.broadcastBall("demo", live);
    await waitFor(ws, (msg) => msg.type === "ball" && msg.seq === live.seq);
    ws.close();

    const ballSeqs = received.filter((msg) => msg.type === "ball").map((msg) => msg.seq);
    assert.deepEqual(ballSeqs, [3, 4, 5, live.seq]);
    assert.equal(new Set(ballSeqs).size, ballSeqs.length);
  });

  it("queues a ball that arrives during replay", async () => {
    // Build a longer gap so replay yields between balls.
    for (let i = 0; i < 30; i += 1) {
      const ball = await matchStore.emitNextBall("demo");
      hub.broadcastBall("demo", ball);
    }
    const snap = await matchStore.snapshot("demo");
    const since = snap.lastSeq - 20;
    const received = [];
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=${since}`);
    ws.on("message", (raw) => received.push(JSON.parse(raw.toString())));

    // Emit during replay, before caught_up.
    await new Promise((resolve) => setTimeout(resolve, 5));
    const during = await matchStore.emitNextBall("demo");
    hub.broadcastBall("demo", during);
    await waitFor(ws, (msg) => msg.type === "caught_up", 8000);
    ws.close();

    const ballSeqs = received.filter((msg) => msg.type === "ball").map((msg) => msg.seq);
    for (let i = 1; i < ballSeqs.length; i += 1) {
      assert.equal(ballSeqs[i], ballSeqs[i - 1] + 1);
    }
    assert.equal(ballSeqs[0], since + 1);
    assert.equal(ballSeqs[ballSeqs.length - 1], during.seq);
    assert.equal(new Set(ballSeqs).size, ballSeqs.length);
  });
});
