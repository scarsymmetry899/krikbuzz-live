const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  computeMatchState,
  isLegalDelivery,
  oversText,
} = require("../src/scoring");

function ball(overrides) {
  return {
    innings: 1,
    overNo: 0,
    deliveryInOver: 1,
    battingTeam: "A",
    bowlingTeam: "B",
    striker: "Batter One",
    nonStriker: "Batter Two",
    bowler: "Bowler One",
    strikerId: "b1",
    nonStrikerId: "b2",
    bowlerId: "w1",
    runsOffBat: 0,
    extras: 0,
    wides: 0,
    noballs: 0,
    byes: 0,
    legbyes: 0,
    penalty: 0,
    wicketType: null,
    playerDismissed: null,
    ...overrides,
  };
}

describe("scoring", () => {
  it("does not count a wide as a legal ball or a ball faced", () => {
    const state = computeMatchState([
      ball({ extras: 1, wides: 1, deliveryInOver: 1 }),
      ball({ runsOffBat: 1, deliveryInOver: 2 }),
    ]);
    const innings = state.innings[0];
    assert.equal(innings.legalBalls, 1);
    assert.equal(innings.overs, "0.1");
    assert.equal(innings.runs, 2);
    assert.equal(innings.batting[0].balls, 1);
    assert.equal(innings.bowling[0].runs, 2);
    assert.equal(innings.extras.wides, 1);
  });

  it("counts a no-ball as a ball faced but not a legal ball", () => {
    const state = computeMatchState([
      ball({ runsOffBat: 4, extras: 1, noballs: 1 }),
    ]);
    const innings = state.innings[0];
    assert.equal(isLegalDelivery(ball({ noballs: 1 })), false);
    assert.equal(innings.legalBalls, 0);
    assert.equal(innings.runs, 5);
    assert.equal(innings.batting[0].runs, 4);
    assert.equal(innings.batting[0].balls, 1);
    assert.equal(innings.bowling[0].runs, 5);
  });

  it("adds byes to the team total and not to the batter or bowler", () => {
    const state = computeMatchState([
      ball({ extras: 2, byes: 2 }),
    ]);
    const innings = state.innings[0];
    assert.equal(innings.runs, 2);
    assert.equal(innings.legalBalls, 1);
    assert.equal(innings.batting[0].runs, 0);
    assert.equal(innings.batting[0].balls, 1);
    assert.equal(innings.bowling[0].runs, 0);
    assert.equal(innings.extras.byes, 2);
  });

  it("treats a run-out as a team wicket and not a bowler wicket", () => {
    const state = computeMatchState([
      ball({
        wicketType: "run out",
        playerDismissed: "Batter One",
        playerDismissedId: "b1",
        fielder1: "Fielder",
      }),
    ]);
    const innings = state.innings[0];
    assert.equal(innings.wickets, 1);
    assert.equal(innings.bowling[0].wickets, 0);
    assert.equal(innings.batting[0].out, true);
    assert.equal(innings.fallOfWickets[0].player, "Batter One");
  });

  it("advances the over after six legal balls, ignoring a wide in between", () => {
    const deliveries = [];
    deliveries.push(ball({ extras: 1, wides: 1, deliveryInOver: 1 }));
    for (let i = 1; i <= 6; i += 1) {
      deliveries.push(ball({ deliveryInOver: i + 1, runsOffBat: 0 }));
    }
    const state = computeMatchState(deliveries);
    assert.equal(state.innings[0].legalBalls, 6);
    assert.equal(state.innings[0].overs, "1.0");
    assert.equal(oversText(6), "1.0");
    // A wide charges a run to the bowler, so this over is not a maiden.
    assert.equal(state.innings[0].bowling[0].maidens, 0);
  });

  it("counts a maiden when six legal dots concede no bowler runs", () => {
    const deliveries = [];
    for (let i = 1; i <= 6; i += 1) {
      deliveries.push(ball({ deliveryInOver: i, runsOffBat: 0 }));
    }
    const state = computeMatchState(deliveries);
    assert.equal(state.innings[0].bowling[0].maidens, 1);
  });

  it("does not treat retired hurt as a wicket", () => {
    const state = computeMatchState([
      ball({ wicketType: "retired hurt", playerDismissed: "Batter One" }),
    ]);
    assert.equal(state.innings[0].wickets, 0);
  });
});
