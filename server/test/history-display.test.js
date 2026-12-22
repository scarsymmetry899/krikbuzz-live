const { describe, it, before } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { prepareEnv } = require("./helpers");

prepareEnv();

const { openHistoryDb } = require("../src/db");
const { createHistory } = require("../src/history");

describe("batter v bowler display", () => {
  let formatBatterBowlerLine;
  let formatBatterHistoryLine;
  let history;

  before(async () => {
    const moduleUrl = pathToFileURL(
      path.resolve(__dirname, "../../client/src/historyFormat.js")
    ).href;
    ({ formatBatterBowlerLine, formatBatterHistoryLine } = await import(moduleUrl));
    history = createHistory(openHistoryDb());
  });

  it("pins Kohli v Rabada to 91 balls, 131 runs and 5 bowler wickets", () => {
    const row = history.forBall(
      {
        innings: 1,
        overNo: 1,
        striker: "V Kohli",
        bowler: "K Rabada",
        strikerId: "ba607b88",
        bowlerId: "e62dd25d",
      },
      { ground: "Narendra Modi Stadium, Ahmedabad", targetRuns: 156, score: { legalBalls: 6, runs: 0, wickets: 0 } }
    ).batterVsBowler;

    assert.equal(row.balls, 91);
    assert.equal(row.runs, 131);
    assert.equal(row.bowlerWickets, 5);
    assert.equal(row.dismissals, 6);

    const line = formatBatterBowlerLine(row, "missing");
    assert.match(line, /91 balls/);
    assert.match(line, /131 runs/);
    assert.match(line, /out 5/);
    assert.doesNotMatch(line, /out 6/);
    assert.match(line, /1 other dismissal not credited to the bowler/);
  });

  it("shows a bowler-wicket count of 0 as 0", () => {
    const line = formatBatterBowlerLine(
      {
        balls: 4,
        runs: 0,
        strikeRate: 0,
        dismissals: 0,
        bowlerWickets: 0,
        matches: 1,
        firstDate: "2020-01-01",
        lastDate: "2020-01-01",
      },
      "missing"
    );
    assert.match(line, /0 runs/);
    assert.match(line, /out 0/);
    assert.doesNotMatch(line, /other dismissal/);
  });

  it("keeps all dismissals on batter-at-ground and batter-by-phase lines", () => {
    const ground = history.forBall(
      {
        innings: 1,
        overNo: 1,
        striker: "V Kohli",
        bowler: "K Rabada",
        strikerId: "ba607b88",
        bowlerId: "e62dd25d",
      },
      { ground: "Narendra Modi Stadium, Ahmedabad", targetRuns: 156, score: { legalBalls: 6, runs: 0, wickets: 0 } }
    );
    const groundLine = formatBatterHistoryLine(ground.batterAtGround, "missing");
    const phaseLine = formatBatterHistoryLine(ground.batterByPhase, "missing");
    assert.match(groundLine, /394 balls/);
    assert.match(groundLine, /548 runs/);
    assert.match(groundLine, /out 8/);
    assert.match(phaseLine, /out \d+/);
    assert.doesNotMatch(groundLine, /not credited to the bowler/);
  });
});
