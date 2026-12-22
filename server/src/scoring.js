const TEAM_WICKET_TYPES = new Set([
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

const BOWLER_WICKET_TYPES = new Set([
  "bowled",
  "caught",
  "caught and bowled",
  "lbw",
  "stumped",
  "hit wicket",
]);

function isLegalDelivery(ball) {
  return Number(ball.wides || 0) === 0 && Number(ball.noballs || 0) === 0;
}

function isBallFaced(ball) {
  return Number(ball.wides || 0) === 0;
}

function teamRuns(ball) {
  return Number(ball.runsOffBat || 0) + Number(ball.extras || 0);
}

function bowlerRuns(ball) {
  // Byes, leg-byes and penalty runs are not charged to the bowler.
  return (
    Number(ball.runsOffBat || 0) +
    Number(ball.wides || 0) +
    Number(ball.noballs || 0)
  );
}

function isTeamWicket(ball) {
  return Boolean(ball.wicketType && TEAM_WICKET_TYPES.has(ball.wicketType));
}

function isBowlerWicket(ball) {
  return Boolean(ball.wicketType && BOWLER_WICKET_TYPES.has(ball.wicketType));
}

function oversText(legalBalls) {
  const overs = Math.floor(legalBalls / 6);
  const balls = legalBalls % 6;
  return `${overs}.${balls}`;
}

function runRate(runs, legalBalls) {
  if (!legalBalls) return 0;
  return Math.round((runs * 6 * 100) / legalBalls) / 100;
}

function emptyInnings(innings, battingTeam, bowlingTeam) {
  return {
    innings,
    battingTeam,
    bowlingTeam,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: "0.0",
    runRate: 0,
    extras: { wides: 0, noballs: 0, byes: 0, legbyes: 0, penalty: 0, total: 0 },
    batting: [],
    bowling: [],
    fallOfWickets: [],
    current: {
      striker: null,
      nonStriker: null,
      bowler: null,
    },
  };
}

function ensureBatter(map, order, name, id) {
  if (!map.has(name)) {
    map.set(name, {
      name,
      id: id || null,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      strikeRate: 0,
      out: false,
      dismissal: null,
    });
    order.push(name);
  }
  return map.get(name);
}

function ensureBowler(map, order, name, id) {
  if (!map.has(name)) {
    map.set(name, {
      name,
      id: id || null,
      legalBalls: 0,
      overs: "0.0",
      maidens: 0,
      runs: 0,
      wickets: 0,
      economy: 0,
      wides: 0,
      noballs: 0,
    });
    order.push(name);
  }
  return map.get(name);
}

function batterStrikeRate(batter) {
  if (!batter.balls) return 0;
  return Math.round((batter.runs * 10000) / batter.balls) / 100;
}

function bowlerEconomy(bowler) {
  if (!bowler.legalBalls) return 0;
  return Math.round((bowler.runs * 6 * 100) / bowler.legalBalls) / 100;
}

function dismissalText(ball) {
  if (!ball.wicketType) return null;
  const fielders = [ball.fielder1, ball.fielder2, ball.fielder3].filter(Boolean);
  if (ball.wicketType === "caught" && fielders[0]) return `c ${fielders[0]} b ${ball.bowler}`;
  if (ball.wicketType === "caught and bowled") return `c & b ${ball.bowler}`;
  if (ball.wicketType === "bowled") return `b ${ball.bowler}`;
  if (ball.wicketType === "lbw") return `lbw b ${ball.bowler}`;
  if (ball.wicketType === "stumped" && fielders[0]) return `st ${fielders[0]} b ${ball.bowler}`;
  if (ball.wicketType === "run out") {
    return fielders[0] ? `run out (${fielders[0]})` : "run out";
  }
  return ball.wicketType;
}

function applyBallToInnings(state, ball) {
  state.runs += teamRuns(ball);
  if (isLegalDelivery(ball)) state.legalBalls += 1;
  if (isTeamWicket(ball)) state.wickets += 1;

  state.extras.wides += Number(ball.wides || 0);
  state.extras.noballs += Number(ball.noballs || 0);
  state.extras.byes += Number(ball.byes || 0);
  state.extras.legbyes += Number(ball.legbyes || 0);
  state.extras.penalty += Number(ball.penalty || 0);
  state.extras.total =
    state.extras.wides +
    state.extras.noballs +
    state.extras.byes +
    state.extras.legbyes +
    state.extras.penalty;

  const striker = ensureBatter(state._batters, state._batterOrder, ball.striker, ball.strikerId);
  ensureBatter(state._batters, state._batterOrder, ball.nonStriker, ball.nonStrikerId);
  if (isBallFaced(ball)) striker.balls += 1;
  striker.runs += Number(ball.runsOffBat || 0);
  if (Number(ball.runsOffBat || 0) === 4) striker.fours += 1;
  if (Number(ball.runsOffBat || 0) === 6) striker.sixes += 1;

  const bowler = ensureBowler(state._bowlers, state._bowlerOrder, ball.bowler, ball.bowlerId);
  bowler.runs += bowlerRuns(ball);
  bowler.wides += Number(ball.wides || 0);
  bowler.noballs += Number(ball.noballs || 0);
  if (isLegalDelivery(ball)) bowler.legalBalls += 1;
  if (isBowlerWicket(ball)) bowler.wickets += 1;

  if (isTeamWicket(ball) && ball.playerDismissed) {
    const dismissed = ensureBatter(
      state._batters,
      state._batterOrder,
      ball.playerDismissed,
      ball.playerDismissedId
    );
    dismissed.out = true;
    dismissed.dismissal = dismissalText(ball);
    state.fallOfWickets.push({
      wicket: state.wickets,
      runs: state.runs,
      overs: oversText(state.legalBalls),
      player: ball.playerDismissed,
    });
  }

  // Maiden: a completed over with no runs charged to the bowler.
  const overKey = `${ball.innings}:${ball.overNo}:${ball.bowler}`;
  if (!state._overs.has(overKey)) {
    state._overs.set(overKey, { legal: 0, bowlerRuns: 0, bowler: ball.bowler });
  }
  const over = state._overs.get(overKey);
  over.bowlerRuns += bowlerRuns(ball);
  if (isLegalDelivery(ball)) over.legal += 1;
  if (over.legal === 6 && over.bowlerRuns === 0 && !over.countedMaiden) {
    bowler.maidens += 1;
    over.countedMaiden = true;
  }

  state.current = {
    striker: ball.striker,
    nonStriker: ball.nonStriker,
    bowler: ball.bowler,
    strikerId: ball.strikerId || null,
    bowlerId: ball.bowlerId || null,
  };
}

function finaliseInnings(state) {
  state.overs = oversText(state.legalBalls);
  state.runRate = runRate(state.runs, state.legalBalls);
  state.batting = state._batterOrder.map((name) => {
    const batter = state._batters.get(name);
    return { ...batter, strikeRate: batterStrikeRate(batter) };
  });
  state.bowling = state._bowlerOrder.map((name) => {
    const bowler = state._bowlers.get(name);
    return {
      ...bowler,
      overs: oversText(bowler.legalBalls),
      economy: bowlerEconomy(bowler),
    };
  });
  delete state._batters;
  delete state._batterOrder;
  delete state._bowlers;
  delete state._bowlerOrder;
  delete state._overs;
  return state;
}

function newInningsState(innings, battingTeam, bowlingTeam) {
  const state = emptyInnings(innings, battingTeam, bowlingTeam);
  state._batters = new Map();
  state._batterOrder = [];
  state._bowlers = new Map();
  state._bowlerOrder = [];
  state._overs = new Map();
  return state;
}

function computeMatchState(deliveries) {
  const inningsMap = new Map();
  for (const ball of deliveries) {
    if (!inningsMap.has(ball.innings)) {
      inningsMap.set(
        ball.innings,
        newInningsState(ball.innings, ball.battingTeam, ball.bowlingTeam)
      );
    }
    applyBallToInnings(inningsMap.get(ball.innings), ball);
  }
  const innings = [...inningsMap.values()]
    .sort((a, b) => a.innings - b.innings)
    .map(finaliseInnings);
  const current = innings[innings.length - 1] || null;
  return {
    innings,
    currentInnings: current ? current.innings : 0,
    score: current
      ? {
          battingTeam: current.battingTeam,
          bowlingTeam: current.bowlingTeam,
          runs: current.runs,
          wickets: current.wickets,
          overs: current.overs,
          legalBalls: current.legalBalls,
          runRate: current.runRate,
        }
      : {
          battingTeam: null,
          bowlingTeam: null,
          runs: 0,
          wickets: 0,
          overs: "0.0",
          legalBalls: 0,
          runRate: 0,
        },
  };
}

module.exports = {
  TEAM_WICKET_TYPES,
  BOWLER_WICKET_TYPES,
  isLegalDelivery,
  isBallFaced,
  teamRuns,
  bowlerRuns,
  isTeamWicket,
  isBowlerWicket,
  oversText,
  runRate,
  computeMatchState,
  dismissalText,
};
