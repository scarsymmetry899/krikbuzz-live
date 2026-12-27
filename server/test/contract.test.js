const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { prepareEnv } = require("./helpers");

prepareEnv();

const { openLiveDb, openHistoryDb } = require("../src/db");
const { createHistory } = require("../src/history");
const { loadDemoMatch, createMatchStore } = require("../src/matchStore");
const { createApp } = require("../src/app");

describe("contract", () => {
  let server;
  let base;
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
    const { port } = server.address();
    base = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  async function json(path, options) {
    const res = await fetch(base + path, options);
    const body = await res.json();
    return { res, body };
  }

  it("GET /api/health", async () => {
    const { res, body } = await json("/api/health");
    assert.equal(res.status, 200);
    assert.equal(body.status, "ok");
    assert.equal(typeof body.ai?.provider, "string");
    assert.equal(typeof body.ai?.model, "string");
    assert.ok(body.ai.model.length > 0);
    assert.equal(body.ai.apiKey, undefined);
  });

  it("signs up a fan and logs in with a bearer token", async () => {
    const signup = await json("/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "newfan@example.com",
        password: "password12",
        name: "New Fan",
      }),
    });
    assert.equal(signup.res.status, 201);
    assert.equal(typeof signup.body.token, "string");
    assert.equal(signup.body.user.role, "fan");
    assert.equal(signup.body.user.email, "newfan@example.com");

    const login = await json("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "fan@krikbuzz.local", password: "fan-password-1" }),
    });
    assert.equal(login.res.status, 200);
    assert.equal(typeof login.body.token, "string");
    assert.equal(login.body.user.role, "fan");
  });

  it("never lets signup create an admin", async () => {
    const signup = await json("/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "wannabe-admin@example.com",
        password: "password12",
        name: "No Admin",
        role: "admin",
      }),
    });
    assert.equal(signup.body.user.role, "fan");
  });

  it("lists matches and returns balls after since", async () => {
    const ball = await matchStore.emitNextBall("demo");
    hub.broadcastBall("demo", ball);
    const matches = await json("/api/matches");
    assert.equal(matches.res.status, 200);
    assert.equal(matches.body.matches[0].id, "demo");

    const afterZero = await json("/api/matches/demo/balls?since=0");
    assert.ok(Array.isArray(afterZero.body.balls));
    assert.ok(afterZero.body.balls.length >= 1);
    assert.equal(afterZero.body.balls[0].type, "ball");
    assert.equal(typeof afterZero.body.balls[0].seq, "number");

    const afterLast = await json(`/api/matches/demo/balls?since=${ball.seq}`);
    assert.deepEqual(afterLast.body.balls, []);
  });

  it("returns JSON 404 for an unknown API path", async () => {
    const missing = await json("/api/does-not-exist");
    assert.equal(missing.res.status, 404);
    assert.equal(missing.res.headers.get("content-type").includes("application/json"), true);
    assert.deepEqual(missing.body, { error: "Not found" });
  });

  it("rejects simulate for a fan and allows an admin", async () => {
    const fanLogin = await json("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "fan@krikbuzz.local", password: "fan-password-1" }),
    });
    const fanSim = await json("/api/matches/demo/simulate", {
      method: "POST",
      headers: { authorization: `Bearer ${fanLogin.body.token}` },
    });
    assert.equal(fanSim.res.status, 403);

    const adminLogin = await json("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "admin@krikbuzz.local", password: "admin-password-1" }),
    });
    const adminSim = await json("/api/matches/demo/simulate", {
      method: "POST",
      headers: { authorization: `Bearer ${adminLogin.body.token}` },
    });
    assert.equal(adminSim.res.status, 200);
    assert.equal(adminSim.body.ball.type, "ball");
    assert.equal(typeof adminSim.body.ball.seq, "number");
  });
});
