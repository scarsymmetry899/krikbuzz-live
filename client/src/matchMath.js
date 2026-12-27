const TEAM_WICKETS = new Set([
  "bowled",
  "caught",
  "caught and bowled",
  "lbw",
  "stumped",
  "run out",
  "hit wicket",
  "obstructing the field",
  "hit the ball twice",
  "retired out",
]);

export function teamRuns(ball) {
  return Number(ball.runsOffBat || 0) + Number(ball.extras || 0);
}

export function bowlerRuns(ball) {
  return Number(ball.runsOffBat || 0) + Number(ball.wides || 0) + Number(ball.noballs || 0);
}

export function isLegalDelivery(ball) {
  return Number(ball.wides || 0) === 0 && Number(ball.noballs || 0) === 0;
}

export function isTeamWicket(ball) {
  return Boolean(ball.wicketType && TEAM_WICKETS.has(ball.wicketType));
}

export function ballsLeft(legalBalls, maxOvers = 20) {
  return Math.max(0, maxOvers * 6 - Number(legalBalls || 0));
}

export function requiredRate(runsNeeded, remainingBalls) {
  if (!remainingBalls) return null;
  return Math.round((runsNeeded / remainingBalls) * 600) / 100;
}

export function chaseEquation(score, targetRuns, innings, maxOvers = 20) {
  if (Number(innings) < 2 || targetRuns == null) return null;
  const runsNeeded = Math.max(0, Number(targetRuns) - Number(score.runs || 0));
  const remaining = maxOvers == null ? null : ballsLeft(score.legalBalls, maxOvers);
  return {
    runsNeeded,
    ballsLeft: remaining,
    requiredRate: remaining == null ? null : requiredRate(runsNeeded, remaining),
    target: Number(targetRuns),
  };
}

export function phaseName(overNo, maxOvers = 20) {
  if (maxOvers == null) return "Live session";
  if (maxOvers > 20) {
    if (overNo <= 9) return "Powerplay";
    if (overNo <= 39) return "Middle overs";
    return "Death overs";
  }
  if (overNo <= 5) return "Powerplay";
  if (overNo <= 14) return "Middle overs";
  return "Death overs";
}

export function ballsInCurrentOver(deliveries) {
  if (!deliveries.length) return [];
  const last = deliveries[deliveries.length - 1];
  return deliveries.filter(
    (ball) => ball.innings === last.innings && ball.overNo === last.overNo
  );
}

export function runsInOver(balls) {
  return balls.reduce((sum, ball) => sum + teamRuns(ball), 0);
}

export function groupOvers(deliveries) {
  const groups = [];
  for (const ball of deliveries) {
    const last = groups[groups.length - 1];
    if (!last || last.innings !== ball.innings || last.overNo !== ball.overNo) {
      groups.push({
        innings: ball.innings,
        overNo: ball.overNo,
        balls: [ball],
        runs: teamRuns(ball),
      });
    } else {
      last.balls.push(ball);
      last.runs += teamRuns(ball);
    }
  }
  return groups;
}

export function currentPartnership(deliveries) {
  if (!deliveries.length) return null;
  const innings = deliveries[deliveries.length - 1].innings;
  const inningsBalls = deliveries.filter((ball) => ball.innings === innings);
  let start = 0;
  for (let i = 0; i < inningsBalls.length; i += 1) {
    if (isTeamWicket(inningsBalls[i])) start = i + 1;
  }
  const stand = inningsBalls.slice(start);
  const last = inningsBalls[inningsBalls.length - 1];
  const names = [last.striker, last.nonStriker];
  const runsByBatter = { [names[0]]: 0, [names[1]]: 0 };
  let runs = 0;
  let balls = 0;
  for (const ball of stand) {
    runs += teamRuns(ball);
    if (isLegalDelivery(ball)) balls += 1;
    if (runsByBatter[ball.striker] != null) {
      runsByBatter[ball.striker] += Number(ball.runsOffBat || 0);
    }
  }
  return {
    runs,
    balls,
    batters: names.map((name) => ({ name, runs: runsByBatter[name] || 0 })),
  };
}

export function bowlerSpell(deliveries, bowler) {
  if (!deliveries.length || !bowler) {
    return { bowler, oversBowled: 0, slots: [null, null, null, null] };
  }
  const innings = deliveries[deliveries.length - 1].innings;
  const overs = [];
  for (const ball of deliveries) {
    if (ball.innings !== innings || ball.bowler !== bowler) continue;
    let slot = overs.find((item) => item.overNo === ball.overNo);
    if (!slot) {
      slot = { overNo: ball.overNo, runs: 0, wickets: 0, legalBalls: 0 };
      overs.push(slot);
    }
    slot.runs += bowlerRuns(ball);
    if (isLegalDelivery(ball)) slot.legalBalls += 1;
    if (ball.wicketType && ["bowled", "caught", "caught and bowled", "lbw", "stumped", "hit wicket"].includes(ball.wicketType)) {
      slot.wickets += 1;
    }
  }
  return {
    bowler,
    oversBowled: overs.length,
    slots: [0, 1, 2, 3].map((index) => overs[index] || null),
  };
}

export function ballSentence(ball) {
  if (!ball) return "Waiting for the first ball";
  const who = `${ball.striker} to ${ball.bowler}`;
  if (ball.wicketType) {
    const out = ball.playerDismissed || ball.striker;
    return `${who}: ${out} is out, ${ball.wicketType}.`;
  }
  if (ball.wides) return `${who}: wide, ${ball.extras} extra.`;
  if (ball.noballs) return `${who}: no-ball, ${teamRuns(ball)} runs.`;
  if (ball.byes) return `${who}: ${ball.byes} bye${ball.byes === 1 ? "" : "s"}.`;
  if (ball.legbyes) return `${who}: ${ball.legbyes} leg bye${ball.legbyes === 1 ? "" : "s"}.`;
  if (ball.runsOffBat === 0) return `${who}: dot ball.`;
  if (ball.runsOffBat === 4) return `${who}: four.`;
  if (ball.runsOffBat === 6) return `${who}: six.`;
  return `${who}: ${ball.runsOffBat} run${ball.runsOffBat === 1 ? "" : "s"}.`;
}
