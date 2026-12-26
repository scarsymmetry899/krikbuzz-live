const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const { prepareEnv } = require("./helpers");

prepareEnv();
process.env.ASK_PER_MINUTE = "1000";

const { openLiveDb, openHistoryDb } = require("../src/db");
const { createHistory } = require("../src/history");
const { loadDemoMatch, createMatchStore } = require("../src/matchStore");
const { createApp } = require("../src/app");

describe("ask follow-ups and over labels", () => {
  let server;
  let base;
  let matchStore;
  let labels;

  before(async () => {
    labels = await import(pathToFileURL(path.resolve(__dirname, "../../client/src/overLabel.js")).href);
    const liveDb = await openLiveDb();
    const history = createHistory(openHistoryDb());
    matchStore = createMatchStore(liveDb, loadDemoMatch(), history);
    const created = createApp({ liveDb, matchStore, history });
    server = created.server;
    await new Promise((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  async function ask(question) {
    const response = await fetch(base + "/api/matches/demo/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question }),
    });
    const body = await response.json();
    return body.answer;
  }

  async function advance(count) {
    while ((await matchStore.snapshot("demo")).lastSeq < count) await matchStore.emitNextBall("demo");
  }

  it("answers toss questions from the match toss, not the result", async () => {
    await advance(10);
    assert.equal(await ask("Who won the toss?"), "Royal Challengers Bengaluru won the toss and chose to field.");
    assert.equal(await ask("What was the toss?"), "Royal Challengers Bengaluru won the toss and chose to field.");
    assert.match(await ask("Who won the match?"), /not finished/);
  });

  it("names the batters at the crease and the bowler", async () => {
    await advance(20);
    const last = (await matchStore.snapshot("demo")).lastBall.delivery;
    const answer = await ask("Who is batting?");
    assert.match(answer, /on strike/);
    assert.match(answer, /bowling/);
    assert.match(await ask("Who is at the crease?"), /other end/);
    assert.ok(answer.includes(last.bowler.split(" ").at(-1)) || answer.includes(last.bowler));
  });

  it("uses singular six when a batter has hit one six", async () => {
    await advance(79);
    assert.equal(await ask("How many sixes has Arshad Khan hit?"), "Arshad Khan has hit 1 six.");
  });

  it("formats the same ball label and catch-up ranges", () => {
    assert.equal(labels.formatBallLabel({ overNo: 12, deliveryInOver: 1 }), "13.1");
    const missed = [
      { innings: 1, overNo: 9, loopNumber: 1 },
      { innings: 1, overNo: 10, loopNumber: 1 },
      { innings: 1, overNo: 11, loopNumber: 1 },
      { innings: 2, overNo: 0, loopNumber: 1 },
      { innings: 1, overNo: 0, loopNumber: 2 },
    ];
    const copy = labels.catchupCopy(missed);
    assert.match(copy.summary, /Over 10 of innings 1/);
    assert.match(copy.summary, /Over 11 of innings 1/);
    assert.match(copy.summary, /Over 12 of innings 1/);
    assert.match(copy.summary, /innings changed/);
    assert.match(copy.summary, /new loop/);
    assert.doesNotMatch(copy.summary, /previous over/);
    assert.match(copy.caption, /3 overs|innings change|new replay loop/);
    assert.equal(labels.phaseChangeNote({ loopNumber: 1, innings: 1 }, { loopNumber: 1, innings: 2, battingTeam: "Royal Challengers Bengaluru" }), "Innings change. Royal Challengers Bengaluru are batting.");
    assert.equal(labels.phaseChangeNote({ loopNumber: 1, innings: 2 }, { loopNumber: 2, innings: 1 }), "The replay has started again from ball 1.");
  });
});
