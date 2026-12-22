const SMALL_SAMPLE = 12;

function sampleNote(balls) {
  if (balls < SMALL_SAMPLE) return "small sample";
  return null;
}

function withRates(row) {
  if (!row) return null;
  const strikeRate = row.balls ? Math.round((row.runs * 10000) / row.balls) / 100 : 0;
  return {
    balls: row.balls,
    runs: row.runs,
    dismissals: row.dismissals,
    bowlerWickets: row.bowler_wickets ?? undefined,
    dots: row.dots,
    fours: row.fours,
    sixes: row.sixes,
    matches: row.matches,
    strikeRate,
    firstDate: row.first_date,
    lastDate: row.last_date,
    competitions: row.competitions,
    sampleNote: sampleNote(row.balls),
  };
}

function createHistory(historyDb) {
  const metaRows = historyDb.prepare("SELECT key, value FROM meta").all();
  const meta = Object.fromEntries(metaRows.map((row) => [row.key, row.value]));

  const batterBowler = historyDb.prepare(`
    SELECT * FROM batter_bowler WHERE batter_id = ? AND bowler_id = ?
  `);
  const batterGround = historyDb.prepare(`
    SELECT * FROM batter_ground WHERE batter_id = ? AND ground = ?
  `);
  const batterPhase = historyDb.prepare(`
    SELECT * FROM batter_phase WHERE batter_id = ? AND phase = ?
  `);
  const similar = historyDb.prepare(`
    SELECT
      count(*) AS situations,
      sum(CASE WHEN chase_won = 1 THEN 1 ELSE 0 END) AS won,
      sum(CASE WHEN chase_won = 0 THEN 1 ELSE 0 END) AS lost,
      min(start_date) AS first_date,
      max(start_date) AS last_date,
      avg(needed) AS avg_needed,
      avg(target) AS avg_target
    FROM chase_snapshots
    WHERE after_over = ?
      AND needed BETWEEN ? AND ?
      AND wickets BETWEEN ? AND ?
  `);

  function phaseForOver(overNo) {
    if (overNo <= 5) return "powerplay";
    if (overNo <= 14) return "middle";
    return "death";
  }

  function forBall(ball, matchState) {
    const phase = phaseForOver(ball.overNo);
    const vsBowler = withRates(batterBowler.get(ball.strikerId, ball.bowlerId));
    const atGround = withRates(batterGround.get(ball.strikerId, matchState.ground));
    const byPhase = withRates(batterPhase.get(ball.strikerId, phase));

    let similarChases = null;
    if (ball.innings === 2 && matchState.score) {
      const afterOver = Math.floor(matchState.score.legalBalls / 6);
      if (afterOver >= 1 && matchState.score.legalBalls % 6 === 0) {
        const target = matchState.targetRuns;
        const needed = target - matchState.score.runs;
        const wickets = matchState.score.wickets;
        const row = similar.get(
          afterOver,
          needed - 6,
          needed + 6,
          Math.max(0, wickets - 1),
          wickets + 1
        );
        similarChases = {
          label: "Past IPL chases in similar situations",
          afterOver,
          needed,
          wickets,
          filter: `needed ${needed - 6} to ${needed + 6}, wickets ${Math.max(0, wickets - 1)} to ${wickets + 1}, after ${afterOver} overs`,
          situations: row.situations,
          won: row.won || 0,
          lost: row.lost || 0,
          firstDate: row.first_date,
          lastDate: row.last_date,
          competitions: "IPL",
          note: "This is a record of past chases, not a win probability.",
        };
      }
    }

    return {
      striker: { id: ball.strikerId, name: ball.striker },
      bowler: { id: ball.bowlerId, name: ball.bowler },
      ground: matchState.ground,
      phase,
      batterVsBowler: vsBowler,
      batterAtGround: atGround,
      batterByPhase: byPhase,
      similarChases,
      cutoff: meta.cutoff,
      competitions: meta.competitions,
      smallSampleBalls: SMALL_SAMPLE,
    };
  }

  function similarChases(afterOver, needed, wickets) {
    const row = similar.get(
      afterOver,
      needed - 6,
      needed + 6,
      Math.max(0, wickets - 1),
      wickets + 1
    );
    return {
      situations: row.situations,
      won: row.won || 0,
      lost: row.lost || 0,
    };
  }

  function pair(batterId, bowlerId) {
    return withRates(batterBowler.get(batterId, bowlerId));
  }

  function atGround(batterId, ground) {
    return withRates(batterGround.get(batterId, ground));
  }

  function byPhase(batterId, phase) {
    return withRates(batterPhase.get(batterId, phase));
  }

  return { meta, forBall, phaseForOver, pair, atGround, byPhase, similarChases };
}

module.exports = { createHistory, SMALL_SAMPLE };
