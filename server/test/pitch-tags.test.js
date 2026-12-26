const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { prepareEnv } = require("./helpers");

prepareEnv();
process.env.ASK_PER_MINUTE = "1000";

const { openLiveDb, openHistoryDb } = require("../src/db");
const { createHistory } = require("../src/history");
const { loadDemoMatch, createMatchStore } = require("../src/matchStore");
const { createApp } = require("../src/app");
const { lengthFromY, lineFromX, pitchLabel } = require("../src/pitchTags");

describe("pitch tags", () => {
  let server;
  let base;
  let matchStore;
  let liveDb;
  let fanToken;
  let adminToken;

  before(async () => {
    liveDb = await openLiveDb();
    const history = createHistory(openHistoryDb());
    matchStore = createMatchStore(liveDb, loadDemoMatch(), history);
    const created = createApp({ liveDb, matchStore, history });
    server = created.server;
    await new Promise((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${server.address().port}`;
    for (let i = 0; i < 6; i += 1) await matchStore.emitNextBall("demo");

    const fan = await fetch(base + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "fan@krikbuzz.local", password: "fan-password-1" }),
    }).then((res) => res.json());
    fanToken = fan.token;

    const admin = await fetch(base + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "admin@krikbuzz.local", password: "admin-password-1" }),
    }).then((res) => res.json());
    adminToken = admin.token;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  async function json(path, options) {
    const res = await fetch(base + path, options);
    const body = await res.json();
    return { res, body };
  }

  it("derives length and line from the pitch coordinates", () => {
    assert.equal(lengthFromY(0.05), "yorker");
    assert.equal(lengthFromY(0.25), "full");
    assert.equal(lengthFromY(0.5), "good");
    assert.equal(lengthFromY(0.9), "short");
    assert.equal(lineFromX(0.05), "wide_off");
    assert.equal(lineFromX(0.3), "outside_off");
    assert.equal(pitchLabel({ lengthZone: "good", lineZone: "outside_off" }), "good length, outside off");
  });

  it("requires login to read tags and admin to write them", async () => {
    const anon = await json("/api/matches/demo/pitch-tags");
    assert.equal(anon.res.status, 401);

    const fanRead = await json("/api/matches/demo/pitch-tags", {
      headers: { authorization: `Bearer ${fanToken}` },
    });
    assert.equal(fanRead.res.status, 200);
    assert.deepEqual(fanRead.body.tags, []);

    const fanWrite = await json("/api/matches/demo/pitch-tags/5", {
      method: "PUT",
      headers: { authorization: `Bearer ${fanToken}`, "content-type": "application/json" },
      body: JSON.stringify({ x: 0.3, y: 0.5, length_zone: "good", line_zone: "outside_off" }),
    });
    assert.equal(fanWrite.res.status, 403);

    const fanDelete = await json("/api/matches/demo/pitch-tags/5", {
      method: "DELETE",
      headers: { authorization: `Bearer ${fanToken}` },
    });
    assert.equal(fanDelete.res.status, 403);
  });

  it("rejects coordinates and zones outside the allowed ranges", async () => {
    const badX = await json("/api/matches/demo/pitch-tags/5", {
      method: "PUT",
      headers: { authorization: `Bearer ${adminToken}`, "content-type": "application/json" },
      body: JSON.stringify({ x: 1.2, y: 0.5, length_zone: "good", line_zone: "off" }),
    });
    assert.equal(badX.res.status, 400);

    const badZone = await json("/api/matches/demo/pitch-tags/5", {
      method: "PUT",
      headers: { authorization: `Bearer ${adminToken}`, "content-type": "application/json" },
      body: JSON.stringify({ x: 0.4, y: 0.5, length_zone: "bouncer", line_zone: "off" }),
    });
    assert.equal(badZone.res.status, 400);
  });

  it("persists an admin tag and answers Ask from that tag", async () => {
    const saved = await json("/api/matches/demo/pitch-tags/5", {
      method: "PUT",
      headers: { authorization: `Bearer ${adminToken}`, "content-type": "application/json" },
      body: JSON.stringify({ x: 0.31, y: 0.52, length_zone: "good", line_zone: "outside_off" }),
    });
    assert.equal(saved.res.status, 200);
    assert.equal(saved.body.tag.deliveryIndex, 5);
    assert.equal(saved.body.tag.lengthZone, "good");
    assert.equal(saved.body.tag.lineZone, "outside_off");

    const row = await liveDb.prepare("SELECT * FROM ball_pitch_tags WHERE match_id = ? AND delivery_index = ?").get("demo", 5);
    assert.equal(row.length_zone, "good");
    assert.equal(row.line_zone, "outside_off");
    assert.equal(row.x, 0.31);
    assert.equal(row.y, 0.52);

    const listed = await json("/api/matches/demo/pitch-tags", {
      headers: { authorization: `Bearer ${fanToken}` },
    });
    assert.equal(listed.body.tags.length, 1);
    assert.equal(listed.body.tags[0].label, "good length, outside off");

    const balls = await json("/api/matches/demo/balls?since=0");
    const tagged = balls.body.balls.find((ball) => ball.deliveryIndex === 5);
    assert.equal(tagged.pitchTag.lengthZone, "good");

    const pitched = await json("/api/matches/demo/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question: "Where did the last ball pitch?" }),
    });
    assert.equal(pitched.body.answer, "Pitched: good length, outside off.");
  });

  it("clears a tag and Ask then says pitching is not recorded", async () => {
    const cleared = await json("/api/matches/demo/pitch-tags/5", {
      method: "DELETE",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(cleared.res.status, 200);
    assert.equal(cleared.body.cleared, true);

    const listed = await json("/api/matches/demo/pitch-tags", {
      headers: { authorization: `Bearer ${fanToken}` },
    });
    assert.equal(listed.body.tags.length, 0);

    const pitched = await json("/api/matches/demo/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question: "Where did the last ball pitch?" }),
    });
    assert.equal(pitched.body.answer, "Pitching is not recorded for this ball.");
  });

  it("returns a written recap for missed balls", async () => {
    const recap = await json("/api/matches/demo/recap?since=2");
    assert.equal(recap.res.status, 200);
    assert.match(recap.body.text, /While you were away/);
    assert.ok(recap.body.balls >= 1);

    const empty = await json("/api/matches/demo/recap?since=6");
    assert.match(empty.body.text, /no new ball was bowled/);
  });
});
