const {
  computeMatchState,
  isLegalDelivery,
  isTeamWicket,
  isBowlerWicket,
  teamRuns,
  bowlerRuns,
} = require("./scoring");
const { runsWord, ballsWord, wicketsWord, oversWord, timesWord } = require("./words");

const FACTS_VERSION = "4";
const SMALL_SAMPLE = 12;
const HISTORY_SCOPE = "IPL and men's T20 internationals before this match";

function phaseName(overNo) {
  if (overNo <= 5) return "powerplay";
  if (overNo <= 14) return "middle overs";
  return "death overs";
}

function ballsLeft(legalBalls) {
  return Math.max(0, 120 - legalBalls);
}

function requiredRate(needed, left) {
  if (!left) return null;
  return Math.round((needed / left) * 600) / 100;
}

function chaseOf(score, targetRuns) {
  if (!score) return null;
  const needed = Math.max(0, targetRuns - score.runs);
  const left = ballsLeft(score.legalBalls);
  return {
    needed,
    ballsLeft: left,
    requiredRate: requiredRate(needed, left),
    target: targetRuns,
  };
}

function partnership(deliveries) {
  if (!deliveries.length) return { runs: 0, balls: 0 };
  const innings = deliveries[deliveries.length - 1].innings;
  const balls = deliveries.filter((ball) => ball.innings === innings);
  let start = 0;
  for (let i = 0; i < balls.length; i += 1) {
    if (isTeamWicket(balls[i])) start = i + 1;
  }
  let runs = 0;
  let faced = 0;
  for (const ball of balls.slice(start)) {
    runs += teamRuns(ball);
    if (isLegalDelivery(ball)) faced += 1;
  }
  return { runs, balls: faced };
}

function partnershipBefore(deliveries) {
  if (deliveries.length < 2) return { runs: 0, balls: 0 };
  const previous = deliveries.slice(0, -1);
  const innings = deliveries[deliveries.length - 1].innings;
  const balls = previous.filter((ball) => ball.innings === innings);
  let start = 0;
  for (let i = 0; i < balls.length; i += 1) {
    if (isTeamWicket(balls[i])) start = i + 1;
  }
  const stand = balls.slice(start);
  let runs = 0;
  let faced = 0;
  for (const ball of stand) {
    runs += teamRuns(ball);
    if (isLegalDelivery(ball)) faced += 1;
  }
  return { runs, balls: faced };
}

function batterCard(state, name) {
  for (const innings of state.innings) {
    const row = innings.batting.find((batter) => batter.name === name);
    if (row) return row;
  }
  return null;
}

function bowlerCard(state, name) {
  const innings = state.innings[state.innings.length - 1];
  return innings?.bowling.find((bowler) => bowler.name === name) || null;
}

function dotsInARow(deliveries) {
  let count = 0;
  const innings = deliveries[deliveries.length - 1].innings;
  for (let i = deliveries.length - 1; i >= 0; i -= 1) {
    const ball = deliveries[i];
    if (ball.innings !== innings) break;
    if (!isLegalDelivery(ball)) continue;
    if (teamRuns(ball) !== 0 || isTeamWicket(ball)) break;
    count += 1;
  }
  return count;
}

function overSummary(deliveries) {
  const last = deliveries[deliveries.length - 1];
  if (!isLegalDelivery(last)) return null;
  const state = computeMatchState(deliveries);
  if (state.score.legalBalls % 6 !== 0) return null;
  const balls = deliveries.filter((ball) => ball.innings === last.innings && ball.overNo === last.overNo);
  let runs = 0;
  let wickets = 0;
  for (const ball of balls) {
    runs += teamRuns(ball);
    if (isTeamWicket(ball)) wickets += 1;
  }
  return { overNumber: last.overNo + 1, runs, wickets, balls: balls.length };
}

function newBatterFirstBall(deliveries) {
  const last = deliveries[deliveries.length - 1];
  const earlier = deliveries.filter(
    (ball) => ball.innings === last.innings && (ball.striker === last.striker || ball.nonStriker === last.striker)
  );
  return earlier.length === 1 && last.striker === deliveries[deliveries.length - 1].striker;
}

function eventKind(delivery) {
  if (delivery.wicketType) return "wicket";
  if (delivery.wides) return "wide";
  if (delivery.noballs) return "noball";
  if (delivery.byes) return "bye";
  if (delivery.legbyes) return "legbye";
  if (Number(delivery.runsOffBat) === 0) return "dot";
  if (Number(delivery.runsOffBat) === 4) return "four";
  if (Number(delivery.runsOffBat) === 6) return "six";
  return "runs";
}

function eventPhrase(delivery) {
  const kind = eventKind(delivery);
  if (kind === "wicket") {
    const who = delivery.playerDismissed || delivery.striker;
    return `${who} is out, ${delivery.wicketType}`;
  }
  if (kind === "wide") return "wide";
  if (kind === "noball") return "no-ball";
  if (kind === "bye") return `${runsWord(delivery.byes)} byes`;
  if (kind === "legbye") return `${runsWord(delivery.legbyes)} leg byes`;
  if (kind === "dot") return "no run";
  if (kind === "four") return "four";
  if (kind === "six") return "six";
  return runsWord(delivery.runsOffBat);
}

function buildFacts({ deliveries, deliveryIndex, history, targetRuns }) {
  const delivery = deliveries[deliveries.length - 1];
  const beforeDeliveries = deliveries.slice(0, -1);
  const before = beforeDeliveries.length ? computeMatchState(beforeDeliveries) : null;
  const after = computeMatchState(deliveries);
  const score = after.score;
  const chaseBefore =
    delivery.innings === 2 && before ? chaseOf(before.score, targetRuns) : delivery.innings === 2 ? chaseOf({ runs: 0, legalBalls: 0 }, targetRuns) : null;
  const chaseAfter = delivery.innings === 2 ? chaseOf(score, targetRuns) : null;
  const batter = batterCard(after, delivery.striker);
  const dismissedName = delivery.playerDismissed || (delivery.wicketType ? delivery.striker : null);
  const dismissed = dismissedName ? batterCard(after, dismissedName) : null;
  const spell = bowlerCard(after, delivery.bowler);
  const inningsBalls = deliveries.filter((ball) => ball.innings === delivery.innings);
  const contest = deliveries.filter(
    (ball) => ball.innings === delivery.innings && ball.striker === delivery.striker && ball.bowler === delivery.bowler
  );
  const contestRuns = contest.reduce((sum, ball) => sum + Number(ball.runsOffBat || 0), 0);
  const overBalls = deliveries.filter((ball) => ball.innings === delivery.innings && ball.overNo === delivery.overNo);
  const overRuns = overBalls.reduce((sum, ball) => sum + teamRuns(ball), 0);
  const dotsInOver = overBalls.filter((ball) => isLegalDelivery(ball) && teamRuns(ball) === 0 && !isTeamWicket(ball)).length;
  const firstBallOfMatch = deliveryIndex === 0;
  const firstBallOfInnings = inningsBalls.length === 1;
  const inningsClosed = delivery.innings === 1 && score.legalBalls >= 120;
  const allOut = score.wickets >= 10;
  const firstInningsDone = delivery.innings === 1 && (inningsClosed || allOut);
  const matchWon = Boolean(chaseAfter && chaseAfter.needed === 0);
  const fifty = batter && batter.runs >= 50 && batter.runs - Number(delivery.runsOffBat || 0) < 50;
  const hundred = batter && batter.runs >= 100 && batter.runs - Number(delivery.runsOffBat || 0) < 100;
  const h2h = history?.batterVsBowler || null;
  const ground = history?.batterAtGround || null;
  const phase = history?.batterByPhase || null;

  const bindings = [];
  function bind(id, text, names, numbers) {
    bindings.push({ id, text, names: names.filter(Boolean), numbers: numbers.map(String) });
    return { id, text };
  }

  const facts = [];
  facts.push(
    bind(
      "event",
      `${delivery.bowler} to ${delivery.striker}, ${eventPhrase(delivery)}.`,
      [delivery.bowler, delivery.striker, dismissedName],
      [delivery.runsOffBat, delivery.wides, delivery.noballs, delivery.byes, delivery.legbyes].filter((n) => Number(n) > 0)
    )
  );
  facts.push(
    bind(
      "score",
      `${score.battingTeam} are ${score.runs} for ${score.wickets} after ${score.overs} overs.`,
      [score.battingTeam],
      [score.runs, score.wickets, score.overs]
    )
  );

  return {
    version: FACTS_VERSION,
    deliveryIndex,
    delivery,
    bowler: delivery.bowler,
    batter: delivery.striker,
    nonStriker: delivery.nonStriker,
    eventKind: eventKind(delivery),
    eventPhrase: eventPhrase(delivery),
    firstBallOfMatch,
    firstBallOfInnings,
    newBatterFirstBall: newBatterFirstBall(deliveries),
    fifty: Boolean(fifty),
    hundred: Boolean(hundred),
    batterRuns: batter ? batter.runs : 0,
    batterBalls: batter ? batter.balls : 0,
    batterRunsBefore: batter ? batter.runs - Number(delivery.runsOffBat || 0) : 0,
    dismissedName,
    dismissedRuns: dismissed ? dismissed.runs : null,
    dismissedBalls: dismissed ? dismissed.balls : null,
    partnershipBefore: partnershipBefore(deliveries),
    partnershipNow: partnership(deliveries),
    standFifty: partnershipBefore(deliveries).runs < 50 && partnership(deliveries).runs >= 50,
    score,
    scoreBefore: before ? before.score : null,
    chaseBefore,
    chaseAfter,
    dotsInARow: dotsInARow(deliveries),
    over: overSummary(deliveries),
    firstInningsDone,
    targetSet: firstInningsDone ? score.runs + 1 : null,
    matchWon,
    wicketsLeft: matchWon ? 10 - score.wickets : null,
    ballsLeft: chaseAfter ? chaseAfter.ballsLeft : ballsLeft(score.legalBalls),
    spell: spell
      ? { overs: spell.overs, runs: spell.runs, wickets: spell.wickets, legalBalls: spell.legalBalls }
      : null,
    h2h,
    ground,
    phaseSample: phase,
    phaseName: phaseName(delivery.overNo),
    similarChases: history?.similarChases || null,
    historyScope: HISTORY_SCOPE,
    contestBalls: contest.length,
    contestRuns,
    firstContestBall: contest.length === 1,
    overRuns,
    dotsInOver,
    startChaseRate: Math.round((targetRuns / 20) * 10) / 10,
    powerplayEnd: delivery.innings === 1 && score.legalBalls === 36,
    chaseHalfway: delivery.innings === 2 && score.legalBalls === 60,
    lastOver: delivery.innings === 2 && score.legalBalls >= 114 && score.legalBalls < 120 && !matchWon,
    targetNear: Boolean(chaseAfter && chaseAfter.needed > 0 && chaseAfter.needed <= 12),
    players: null,
    facts,
    bindings,
    allowedNames: [
      delivery.striker,
      delivery.bowler,
      delivery.nonStriker,
      dismissedName,
      score.battingTeam,
      score.bowlingTeam,
    ].filter(Boolean),
    allowedNumbers: [],
    smallSample: SMALL_SAMPLE,
  };
}

function collectNumbers(facts) {
  const numbers = new Set();
  const blob = JSON.stringify(facts);
  for (const match of blob.matchAll(/\d+(?:\.\d+)?/g)) numbers.add(match[0]);
  facts.allowedNumbers = [...numbers];
  return facts;
}

module.exports = {
  FACTS_VERSION,
  SMALL_SAMPLE,
  HISTORY_SCOPE,
  buildFacts: (input) => collectNumbers(buildFacts(input)),
  phaseName,
  ballsLeft,
  requiredRate,
  partnershipBefore,
  partnership,
};
