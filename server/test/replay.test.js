const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { prepareEnv } = require("./helpers");

prepareEnv();

const { openLiveDb, openHistoryDb } = require("../src/db");
const { createHistory } = require("../src/history");
const { loadDemoMatch, createMatchStore } = require("../src/matchStore");
const { computeMatchState } = require("../src/scoring");

describe("demo replay totals", () => {
  it("ends on GT 155/8 and RCB 161/5 from the 233 stored deliveries", () => {
    const demo = loadDemoMatch();
    assert.equal(demo.deliveries.length, 233);
    const state = computeMatchState(demo.deliveries);
    assert.equal(state.innings[0].battingTeam, "Gujarat Titans");
    assert.equal(state.innings[0].runs, 155);
    assert.equal(state.innings[0].wickets, 8);
    assert.equal(state.innings[1].battingTeam, "Royal Challengers Bengaluru");
    assert.equal(state.innings[1].runs, 161);
    assert.equal(state.innings[1].wickets, 5);
  });
});

describe("history cross-check", () => {
  it("reads Kohli figures from the bundled database", () => {
    prepareEnv();
    const historyDb = openHistoryDb();
    const rabada = historyDb
      .prepare("SELECT balls, runs, dismissals, bowler_wickets FROM batter_bowler WHERE batter_id = ? AND bowler_id = ?")
      .get("ba607b88", "e62dd25d");
    const rashid = historyDb
      .prepare("SELECT balls, runs, dismissals FROM batter_bowler WHERE batter_id = ? AND bowler_id = ?")
      .get("ba607b88", "5f547c8b");
    const ground = historyDb
      .prepare("SELECT balls, runs FROM batter_ground WHERE batter_id = ? AND ground = ?")
      .get("ba607b88", "Narendra Modi Stadium, Ahmedabad");
    assert.equal(rabada.balls, 91);
    assert.equal(rabada.runs, 131);
    assert.equal(rabada.dismissals, 6);
    assert.equal(rabada.bowler_wickets, 5);
    assert.equal(rashid.balls, 82);
    assert.equal(rashid.runs, 109);
    assert.equal(rashid.dismissals, 2);
    assert.equal(ground.balls, 394);
    assert.equal(ground.runs, 548);
    historyDb.close();
  });
});
