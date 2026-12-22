const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");

async function loadMath() {
  const href = pathToFileURL(path.resolve(__dirname, "../../client/src/matchMath.js")).href;
  return import(href);
}

function ball(overrides) {
  return {
    innings: 1,
    overNo: 0,
    striker: "A",
    nonStriker: "B",
    bowler: "W",
    runsOffBat: 0,
    extras: 0,
    wides: 0,
    noballs: 0,
    byes: 0,
    legbyes: 0,
    wicketType: null,
    playerDismissed: null,
    ...overrides,
  };
}

describe("match math", () => {
  it("counts balls left, runs needed and required rate", async () => {
    const math = await loadMath();
    assert.equal(math.ballsLeft(62), 58);
    const chase = math.chaseEquation({ runs: 103, legalBalls: 62 }, 156, 2);
    assert.equal(chase.runsNeeded, 53);
    assert.equal(chase.ballsLeft, 58);
    assert.equal(chase.requiredRate, 5.48);
    assert.equal(math.chaseEquation({ runs: 10, legalBalls: 6 }, 156, 1), null);
  });

  it("keeps every delivery of an over with wides", async () => {
    const math = await loadMath();
    const deliveries = [
      ball({ overNo: 0, wides: 1, extras: 1 }),
      ball({ overNo: 0, runsOffBat: 1 }),
      ball({ overNo: 0, wides: 1, extras: 1 }),
      ball({ overNo: 1, runsOffBat: 4 }),
    ];
    const current = math.ballsInCurrentOver(deliveries);
    assert.equal(current.length, 1);
    const firstOver = math.groupOvers(deliveries)[0];
    assert.equal(firstOver.balls.length, 3);
    assert.equal(math.runsInOver(firstOver.balls), 3);
  });

  it("resets the partnership after a wicket", async () => {
    const math = await loadMath();
    const deliveries = [
      ball({ striker: "A", nonStriker: "B", runsOffBat: 4 }),
      ball({ striker: "A", nonStriker: "B", wicketType: "caught", playerDismissed: "A" }),
      ball({ striker: "C", nonStriker: "B", runsOffBat: 2 }),
    ];
    const stand = math.currentPartnership(deliveries);
    assert.equal(stand.runs, 2);
    assert.equal(stand.batters.find((row) => row.name === "C").runs, 2);
    assert.equal(stand.batters.find((row) => row.name === "B").runs, 0);
  });

  it("fills spell slots from the bowler's overs", async () => {
    const math = await loadMath();
    const deliveries = [
      ball({ overNo: 0, bowler: "W", runsOffBat: 1 }),
      ball({ overNo: 2, bowler: "W", runsOffBat: 0, wicketType: "bowled", playerDismissed: "A" }),
    ];
    const spell = math.bowlerSpell(deliveries, "W");
    assert.equal(spell.oversBowled, 2);
    assert.equal(spell.slots[0].runs, 1);
    assert.equal(spell.slots[1].wickets, 1);
    assert.equal(spell.slots[2], null);
  });
});
