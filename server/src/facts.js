const { computeMatchState, isLegalDelivery, isTeamWicket, teamRuns, bowlerRuns } = require("./scoring");

const FACTS_VERSION = "1";
const SMALL_SAMPLE = 12;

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

function partnership(deliveries) {
  if (!deliveries.length) return null;
  const innings = deliveries[deliveries.length - 1].innings;
  const balls = deliveries.filter((ball) => ball.innings === innings);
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

function spell(deliveries, bowler) {
  const innings = deliveries[deliveries.length - 1].innings;
  let runs = 0;
  let wickets = 0;
  let legal = 0;
  const overs = new Set();
  for (const ball of deliveries) {
    if (ball.innings !== innings || ball.bowler !== bowler) continue;
    runs += bowlerRuns(ball);
    if (isLegalDelivery(ball)) legal += 1;
    overs.add(ball.overNo);
    if (ball.wicketType && ["bowled", "caught", "caught and bowled", "lbw", "stumped", "hit wicket"].includes(ball.wicketType)) {
      wickets += 1;
    }
  }
  return { overs: overs.size, legalBalls: legal, runs, wickets };
}

function lastBallLabels(deliveries) {
  return deliveries.slice(-6).map((ball) => {
    if (ball.wicketType) return "wicket";
    if (ball.wides) return "wide";
    if (ball.noballs) return "no-ball";
    return String(teamRuns(ball));
  });
}

function batterRuns(state, name) {
  for (const innings of state.innings) {
    const row = innings.batting.find((batter) => batter.name === name);
    if (row) return row.runs;
  }
  return 0;
}

function buildFacts({ delivery, deliveries, deliveryIndex, history, targetRuns, previousFactIds }) {
  const state = computeMatchState(deliveries);
  const score = state.score;
  const chase =
    delivery.innings === 2
      ? {
          needed: Math.max(0, targetRuns - score.runs),
          ballsLeft: ballsLeft(score.legalBalls),
          requiredRate: requiredRate(Math.max(0, targetRuns - score.runs), ballsLeft(score.legalBalls)),
          target: targetRuns,
        }
      : null;
  const h2h = history.batterVsBowler;
  const facts = [];

  facts.push({
    id: "event",
    text: eventText(delivery),
  });
  facts.push({
    id: "score",
    text: `${score.battingTeam} are ${score.runs} for ${score.wickets} after ${score.overs} overs.`,
  });
  if (chase) {
    facts.push({
      id: "chase",
      text: `${score.battingTeam} need ${chase.needed} from ${chase.ballsLeft} balls, required rate ${chase.requiredRate}.`,
    });
  }
  const stand = partnership(deliveries);
  if (stand) {
    facts.push({
      id: "partnership",
      text: `The partnership is ${stand.runs} from ${stand.balls} balls.`,
    });
  }
  const bowlerSpell = spell(deliveries, delivery.bowler);
  facts.push({
    id: "spell",
    text: `${delivery.bowler} has bowled ${bowlerSpell.overs} over${bowlerSpell.overs === 1 ? "" : "s"} in this innings for ${bowlerSpell.runs} runs and ${bowlerSpell.wickets} wicket${bowlerSpell.wickets === 1 ? "" : "s"}.`,
  });
  facts.push({
    id: "phase",
    text: `This ball is in the ${phaseName(delivery.overNo)}.`,
  });
  const recent = lastBallLabels(deliveries);
  facts.push({
    id: "recent",
    text: `The last balls in this innings read ${recent.join(", ")}.`,
  });
  const runsNow = batterRuns(state, delivery.striker);
  const runsBefore = runsNow - Number(delivery.runsOffBat || 0);
  if (runsBefore < 50 && runsNow >= 50) {
    facts.push({ id: "fifty", text: `${delivery.striker} has reached 50.` });
  } else if (runsBefore < 100 && runsNow >= 100) {
    facts.push({ id: "hundred", text: `${delivery.striker} has reached 100.` });
  }

  if (!h2h || h2h.balls < SMALL_SAMPLE) {
    facts.push({
      id: "h2h-small",
      text: `${delivery.striker} and ${delivery.bowler} have hardly met before this match.`,
    });
  } else {
    facts.push({
      id: "h2h",
      text: `Before this match, ${delivery.striker} scored ${h2h.runs} from ${h2h.balls} balls against ${delivery.bowler}, and ${delivery.bowler} dismissed him ${h2h.bowlerWickets ?? 0} time${(h2h.bowlerWickets ?? 0) === 1 ? "" : "s"}.`,
    });
  }
  if (history.batterAtGround) {
    const ground = history.batterAtGround;
    facts.push({
      id: "ground",
      text: `At this ground before this match, ${delivery.striker} scored ${ground.runs} from ${ground.balls} balls.`,
    });
  }
  if (history.batterByPhase) {
    const phase = history.batterByPhase;
    facts.push({
      id: "batter-phase",
      text: `In the ${phaseName(delivery.overNo)} before this match, ${delivery.striker} scored ${phase.runs} from ${phase.balls} balls.`,
    });
  }
  if (history.similarChases && history.similarChases.situations > 0) {
    const chaseRecord = history.similarChases;
    facts.push({
      id: "similar",
      text: `In ${chaseRecord.situations} past IPL chases in a similar position, the chasing side won ${chaseRecord.won} and lost ${chaseRecord.lost}. That is a record, not a prediction.`,
    });
  }

  const previous = new Set(previousFactIds || []);
  const priority = {
    event: 100,
    fifty: 90,
    hundred: 90,
    chase: 80,
    h2h: 75,
    "h2h-small": 40,
    similar: 70,
    spell: 60,
    partnership: 55,
    score: 50,
    ground: 45,
    "batter-phase": 42,
    phase: 30,
    recent: 25,
  };
  const ranked = facts
    .filter((fact) => fact.id === "event" || !previous.has(fact.id))
    .sort((a, b) => (priority[b.id] || 0) - (priority[a.id] || 0));
  const chosen = ranked.slice(0, 4);
  if (!chosen.some((fact) => fact.id === "event")) chosen.unshift(facts[0]);

  const allowedNames = new Set(
    [delivery.striker, delivery.bowler, delivery.nonStriker, delivery.playerDismissed, score.battingTeam, score.bowlingTeam].filter(Boolean)
  );
  const allowedNumbers = new Set();
  const blob = chosen.map((fact) => fact.text).join(" ");
  for (const match of blob.matchAll(/\d+(?:\.\d+)?/g)) allowedNumbers.add(match[0]);

  return {
    version: FACTS_VERSION,
    deliveryIndex,
    bowler: delivery.bowler,
    batter: delivery.striker,
    facts: chosen,
    factIds: chosen.map((fact) => fact.id),
    allowedNames: [...allowedNames],
    allowedNumbers: [...allowedNumbers],
    score,
    chase,
  };
}

function eventText(delivery) {
  if (delivery.wicketType) {
    return `${delivery.bowler} to ${delivery.striker}: ${delivery.playerDismissed || delivery.striker} is out, ${delivery.wicketType}.`;
  }
  if (delivery.wides) return `${delivery.bowler} to ${delivery.striker}: wide.`;
  if (delivery.noballs) return `${delivery.bowler} to ${delivery.striker}: no-ball.`;
  if (delivery.byes) return `${delivery.bowler} to ${delivery.striker}: ${delivery.byes} byes.`;
  if (delivery.legbyes) return `${delivery.bowler} to ${delivery.striker}: ${delivery.legbyes} leg byes.`;
  if (Number(delivery.runsOffBat) === 0) return `${delivery.bowler} to ${delivery.striker}: no run.`;
  if (Number(delivery.runsOffBat) === 4) return `${delivery.bowler} to ${delivery.striker}: four.`;
  if (Number(delivery.runsOffBat) === 6) return `${delivery.bowler} to ${delivery.striker}: six.`;
  const runs = Number(delivery.runsOffBat);
  return `${delivery.bowler} to ${delivery.striker}: ${runs} run${runs === 1 ? "" : "s"}.`;
}

module.exports = { FACTS_VERSION, buildFacts, phaseName, ballsLeft, requiredRate, partnership, spell };
