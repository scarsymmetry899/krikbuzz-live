const { computeMatchState, isTeamWicket, teamRuns } = require("./scoring");
const { runsWord, ballsWord, wicketsWord } = require("./words");
const { displayName } = require("./names");

function inningsSlice(balls, innings) {
  return balls.filter((ball) => ball.delivery.innings === innings);
}

function biggestOver(balls) {
  const overs = new Map();
  for (const ball of balls) {
    const key = `${ball.delivery.innings}:${ball.delivery.overNo}`;
    if (!overs.has(key)) overs.set(key, { innings: ball.delivery.innings, over: ball.delivery.overNo + 1, runs: 0 });
    overs.get(key).runs += teamRuns(ball.delivery);
  }
  return [...overs.values()].sort((a, b) => b.runs - a.runs)[0] || null;
}

function wicketsIn(balls, players) {
  return balls
    .filter((ball) => isTeamWicket(ball.delivery))
    .map((ball) => {
      const who = ball.delivery.playerDismissed || ball.delivery.striker;
      return `${displayName(who, players)}, ${ball.delivery.wicketType} off ${displayName(ball.delivery.bowler, players)}`;
    });
}

function describeInnings(balls, label) {
  if (!balls.length) return "";
  const state = computeMatchState(balls.map((ball) => ball.delivery));
  const startRuns = 0;
  void startRuns;
  return `${label} scored ${runsWord(state.score.runs)} for ${state.score.wickets} from ${ballsWord(balls.length)}`;
}

function recapSince(balls, since, targetRuns = 156, players = []) {
  const missed = balls.filter((ball) => ball.seq > since);
  if (!missed.length) {
    return { text: "While you were away, no new ball was bowled." };
  }

  const loops = [...new Set(missed.map((ball) => ball.loopNumber))];
  const sentences = ["While you were away,"];
  if (loops.length > 1) {
    sentences[0] = "While you were away, the replay started again.";
  }

  const focus = loops.length > 1 ? missed.filter((ball) => ball.loopNumber === loops[loops.length - 1]) : missed;
  const first = inningsSlice(focus, 1);
  const second = inningsSlice(focus, 2);
  const parts = [];
  if (first.length && second.length) {
    const firstState = computeMatchState(first.map((ball) => ball.delivery));
    const secondState = computeMatchState(second.map((ball) => ball.delivery));
    parts.push(
      `Gujarat Titans made ${firstState.score.runs} for ${firstState.score.wickets} in the first innings, and Royal Challengers Bengaluru made ${secondState.score.runs} for ${secondState.score.wickets} in the chase.`
    );
  } else {
    const slice = first.length ? first : second;
    const beforeSame = balls.filter(
      (ball) => ball.seq <= since && ball.loopNumber === slice[0].loopNumber && ball.delivery.innings === slice[0].delivery.innings
    );
    const start = beforeSame.length ? computeMatchState(beforeSame.map((ball) => ball.delivery)).score : { runs: 0, wickets: 0 };
    const end = computeMatchState(
      balls
        .filter((ball) => ball.loopNumber === slice[0].loopNumber && ball.delivery.innings === slice[0].delivery.innings && ball.seq <= slice[slice.length - 1].seq)
        .map((ball) => ball.delivery)
    ).score;
    const runs = end.runs - start.runs;
    const wickets = end.wickets - start.wickets;
    parts.push(
      `${end.battingTeam} scored ${runsWord(runs)} and lost ${wickets === 0 ? "no wickets" : wicketsWord(wickets)}. They are ${end.runs} for ${end.wickets} after ${end.overs} overs.`
    );
  }

  const fallen = wicketsIn(focus, players);
  if (fallen.length && fallen.length <= 3) {
    parts.push(`${fallen.join(". ")}.`);
  } else if (fallen.length > 3) {
    parts.push(`${wicketsWord(fallen.length)} fell. The first of those was ${fallen[0]}.`);
  }

  const topOver = biggestOver(focus);
  if (topOver && topOver.runs >= 10 && focus.length > 6) {
    parts.push(`The biggest over in that stretch was over ${topOver.over} in innings ${topOver.innings}, with ${runsWord(topOver.runs)}.`);
  }

  const last = focus[focus.length - 1];
  if (last.delivery.innings === 2 && last.score.runs >= targetRuns) {
    const left = Math.max(0, 10 - last.score.wickets);
    const ballsLeft = Math.max(0, 120 - last.score.legalBalls);
    parts.push(`${last.score.battingTeam} won by ${wicketsWord(left)} with ${ballsWord(ballsLeft)} left.`);
  } else if (last.delivery.innings === 2) {
    const needed = Math.max(0, targetRuns - last.score.runs);
    const ballsLeft = Math.max(0, 120 - last.score.legalBalls);
    parts.push(`They need ${runsWord(needed)} from ${ballsWord(ballsLeft)}.`);
  } else if (last.score.legalBalls >= 120 || last.score.wickets >= 10) {
    parts.push(`The target is ${last.score.runs + 1}.`);
  }

  const text = `${sentences[0]} ${parts.join(" ")}`.replace(/\s+/g, " ").trim();
  return { text, balls: missed.length };
}

module.exports = { recapSince, describeInnings };
