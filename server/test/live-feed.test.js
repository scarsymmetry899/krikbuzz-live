const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { prepareEnv } = require("./helpers");

prepareEnv();

const {
  extractHeaderMatches,
  sortMatches,
  combineMatchList,
  normalizePlayByPlay,
  normalizeSnapshot,
  createLiveFeed,
  parseMatchId,
} = require("../src/liveFeed");
const { openLiveDb, openHistoryDb } = require("../src/db");
const { createHistory } = require("../src/history");
const { loadDemoMatch, createMatchStore } = require("../src/matchStore");
const { createApp } = require("../src/app");

function fixture(name) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8"));
}

describe("liveFeed normalization", () => {
  it("parses espn match ids and rejects unknown ids", () => {
    assert.deepEqual(parseMatchId("demo"), { kind: "demo", id: "demo" });
    assert.deepEqual(parseMatchId("espn:24286:1529240"), {
      kind: "espn",
      id: "espn:24286:1529240",
      leagueId: "24286",
      eventId: "1529240",
    });
    assert.equal(parseMatchId("nope"), null);
  });

  it("extracts, sorts, and combines header matches with the demo replay", () => {
    const extracted = extractHeaderMatches(fixture("espn-header.json"));
    assert.equal(extracted.length, 3);
    const sorted = sortMatches(extracted);
    assert.equal(sorted[0].shortName, "SA v ENG");
    assert.equal(sorted[0].status, "in");
    assert.equal(sorted[1].shortName, "IND v SL");
    const combined = combineMatchList(extracted, { id: "demo", label: "Replay", teams: ["GT", "RCB"], venue: "Ahmedabad", date: "2026-05-31" });
    assert.equal(combined[0].id, "espn:24198:1525672");
    assert.equal(combined[1].id, "demo");
    assert.equal(combined[1].replay, true);
    assert.ok(combined.some((row) => row.shortName === "IND v SL"));
  });

  it("normalizes play-by-play balls and a live snapshot", () => {
    const balls = normalizePlayByPlay(fixture("espn-sa-eng-pbp.json"), "espn:24198:1525672", ["South Africa", "England"]);
    assert.equal(balls.length, 3);
    assert.equal(balls[1].delivery.runsOffBat, 4);
    assert.equal(balls[2].delivery.wicketType, "bowled");
    assert.equal(balls[2].commentary.text, "bowled");
    const snapshot = normalizeSnapshot({
      matchId: "espn:24198:1525672",
      leagueId: "24198",
      eventId: "1525672",
      summary: fixture("espn-sa-eng-summary.json"),
      balls,
    });
    assert.equal(snapshot.status, "live");
    assert.equal(snapshot.venue, "SuperSport Park, Centurion");
    assert.equal(snapshot.tossWinner, "South Africa");
    assert.ok(snapshot.innings.length >= 1);
    assert.equal(snapshot.current.striker, "Aiden Markram");
  });

  it("returns a scheduled snapshot with squads and no balls", () => {
    const balls = normalizePlayByPlay(fixture("espn-ind-sl-pbp.json"), "espn:24286:1529240", ["India", "Sri Lanka"]);
    assert.deepEqual(balls, []);
    const snapshot = normalizeSnapshot({
      matchId: "espn:24286:1529240",
      leagueId: "24286",
      eventId: "1529240",
      summary: fixture("espn-ind-sl-summary.json"),
      balls,
    });
    assert.equal(snapshot.status, "scheduled");
    assert.equal(snapshot.squads.length, 2);
    assert.match(snapshot.preMatchNote, /19:00|not been bowled|Starts/i);
  });
});

describe("live matches API", () => {
  let server;
  let base;
  let liveFeed;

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
    liveFeed = createLiveFeed({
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
    const matchStore = createMatchStore(liveDb, loadDemoMatch(), history);
    const created = createApp({ liveDb, matchStore, history, liveFeed, provider: { name: "none" } });
    server = created.server;
    await new Promise((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it("GET /api/matches returns live ESPN matches plus demo", async () => {
    const res = await fetch(`${base}/api/matches`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.ok(body.matches.some((row) => row.id === "demo"));
    assert.ok(body.matches.some((row) => row.shortName === "IND v SL"));
    assert.ok(body.matches.some((row) => row.shortName === "SA v ENG" && row.status === "in"));
  });

  it("serves snapshot, balls, scorecard, recap, h2h and ask for an espn match", async () => {
    const id = encodeURIComponent("espn:24198:1525672");
    const snap = await fetch(`${base}/api/matches/${id}`).then((res) => res.json());
    assert.equal(snap.id, "espn:24198:1525672");
    assert.equal(snap.status, "live");
    const balls = await fetch(`${base}/api/matches/${id}/balls?since=0`).then((res) => res.json());
    assert.equal(balls.balls.length, 3);
    const later = await fetch(`${base}/api/matches/${id}/balls?since=${balls.balls[0].seq}`).then((res) => res.json());
    assert.equal(later.balls.length, 2);
    const card = await fetch(`${base}/api/matches/${id}/scorecard`).then((res) => res.json());
    assert.ok(Array.isArray(card.innings));
    const recap = await fetch(`${base}/api/matches/${id}/recap?since=0`).then((res) => res.json());
    assert.match(recap.text, /While you were away/);
    const h2h = await fetch(`${base}/api/matches/${id}/h2h`).then((res) => res.json());
    assert.ok(h2h.history);
    const ask = await fetch(`${base}/api/matches/${id}/ask`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question: "What is the score?" }),
    }).then((res) => res.json());
    assert.ok(ask.answer);
  });

  it("returns empty balls and a pre-match note for a scheduled match", async () => {
    const id = encodeURIComponent("espn:24286:1529240");
    const snapRes = await fetch(`${base}/api/matches/${id}`);
    const snap = await snapRes.json();
    assert.equal(snapRes.status, 200);
    assert.equal(snap.status, "scheduled");
    const balls = await fetch(`${base}/api/matches/${id}/balls?since=0`).then((res) => res.json());
    assert.deepEqual(balls.balls, []);
    assert.ok(balls.preMatchNote);
    const chat = await fetch(`${base}/api/matches/${id}/chat`).then((res) => res.json());
    assert.deepEqual(chat.messages, []);
  });
});
