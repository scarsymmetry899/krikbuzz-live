const { computeMatchState } = require("./scoring");

function recapSince(balls, since, targetRuns = 156) {
  const missed = balls.filter((ball) => ball.seq > since);
  if (!missed.length) {
    return { text: "While you were away: no new ball was bowled." };
  }
  const before = balls.filter((ball) => ball.seq <= since).map((ball) => ball.delivery);
  const after = balls.filter((ball) => ball.seq <= missed[missed.length - 1].seq).map((ball) => ball.delivery);
  const start = computeMatchState(before.filter((ball) => ball.innings === after[after.length - 1].innings));
  const end = computeMatchState(after.filter((ball) => ball.innings === after[after.length - 1].innings));
  const runs = end.score.runs - (before.length ? start.score.runs : 0);
  const wickets = end.score.wickets - (before.length ? start.score.wickets : 0);
  let text = `While you were away: ${missed.length} balls, ${runs} runs, ${wickets} wickets. The score is ${end.score.runs} for ${end.score.wickets} after ${end.score.overs} overs.`;
  if (end.score && missed[missed.length - 1].delivery.innings === 2) {
    const target = missed[missed.length - 1].score ? null : null;
    void target;
  }
  const last = missed[missed.length - 1];
  if (last.currentInnings === 2 && last.score) {
    const needed = Math.max(0, targetRuns - last.score.runs);
    const left = Math.max(0, 120 - last.score.legalBalls);
    text += ` They need ${needed} from ${left} balls.`;
  }
  return { text, balls: missed.length, runs, wickets };
}

module.exports = { recapSince };
