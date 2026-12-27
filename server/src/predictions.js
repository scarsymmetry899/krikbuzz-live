const { isLegalDelivery, teamRuns } = require("./scoring");

const BUCKETS = ["0-5", "6-10", "11+"];

function bucketForRuns(runs) {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
}

function scorePick(pick, actual) {
  if (pick === actual) return { points: 10, result: "exact" };
  const order = BUCKETS.indexOf(pick);
  const actualOrder = BUCKETS.indexOf(actual);
  if (Math.abs(order - actualOrder) === 1) return { points: 3, result: "adjacent" };
  return { points: 0, result: "miss" };
}

function inningsBallLimit(snap, matchStore) {
  if (snap.maxOvers) return snap.maxOvers * 6;
  if (snap.replay || matchStore.demoMatch?.deliveries?.length) return 120;
  return Number.POSITIVE_INFINITY;
}

async function openPrediction(matchStore, matchId) {
  const snap = await matchStore.snapshot(matchId);
  const loopNumber = snap.loopNumber || 1;
  if (snap.status === "complete" && !snap.replay) return null;
  if (!snap.lastBall) return { loopNumber, innings: 1, over: 1 };
  const last = snap.lastBall;
  const balls = await matchStore.loopDeliveriesUntil(matchId, last.loopNumber, last.seq);
  const inningsBalls = balls.filter((row) => row.delivery.innings === last.delivery.innings);
  const lastInnings = inningsBalls[inningsBalls.length - 1];
  const target = snap.targetRuns || matchStore.demoMatch.targetRuns;
  const maxBalls = inningsBallLimit(snap, matchStore);
  const done =
    lastInnings &&
    (lastInnings.score.wickets >= 10 ||
      lastInnings.score.legalBalls >= maxBalls ||
      (last.delivery.innings >= 2 && target && lastInnings.score.runs >= target));
  if (done && last.delivery.innings === 1) return { loopNumber: last.loopNumber, innings: 2, over: 1 };
  if (done && last.delivery.innings >= 2) {
    if (!snap.replay) return null;
    return { loopNumber: last.loopNumber + 1, innings: 1, over: 1 };
  }
  return { loopNumber: last.loopNumber, innings: last.delivery.innings, over: last.delivery.overNo + 2 };
}

async function overStarted(matchStore, matchId, loopNumber, innings, over) {
  const snap = await matchStore.snapshot(matchId);
  if (loopNumber < snap.loopNumber) return true;
  if (loopNumber > snap.loopNumber) return false;
  const balls = await matchStore.loopBallPayloads(matchId, loopNumber);
  return balls.some((ball) => ball.delivery.innings === innings && ball.delivery.overNo === over - 1);
}

function asNumber(value) {
  return value == null ? 0 : Number(value);
}

function createPredictionStore(liveDb, matchStore, resolveMatchStore) {
  function storeFor(matchId) {
    return resolveMatchStore ? resolveMatchStore(matchId) : matchStore;
  }
  const upsert = liveDb.prepare(`
    INSERT INTO predictions (
      match_id, user_id, loop_number, innings, over_no, bucket, points, result, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)
    ON CONFLICT(match_id, user_id, loop_number, innings, over_no) DO UPDATE SET
      bucket = excluded.bucket,
      updated_at = excluded.updated_at
  `);
  const listUser = liveDb.prepare(`
    SELECT loop_number AS "loopNumber", innings, over_no AS over, bucket, points, result, updated_at AS "updatedAt"
    FROM predictions WHERE match_id = ? AND user_id = ?
    ORDER BY loop_number DESC, innings DESC, over_no DESC
  `);
  const unsettled = liveDb.prepare(`
    SELECT id, user_id AS "userId", bucket FROM predictions
    WHERE match_id = ? AND loop_number = ? AND innings = ? AND over_no = ? AND points IS NULL
  `);
  const settleOne = liveDb.prepare(`
    UPDATE predictions SET points = ?, result = ? WHERE id = ?
  `);
  const leaderboard = liveDb.prepare(`
    SELECT users.id AS "userId", users.name AS name,
      COALESCE(SUM(predictions.points), 0) AS points,
      COALESCE(SUM(CASE WHEN predictions.result = 'exact' THEN 1 ELSE 0 END), 0) AS "exactHits",
      COALESCE(SUM(CASE WHEN predictions.result = 'adjacent' THEN 1 ELSE 0 END), 0) AS "adjacentHits"
    FROM predictions
    JOIN users ON users.id = predictions.user_id
    WHERE predictions.match_id = ? AND predictions.points IS NOT NULL
    GROUP BY users.id
    ORDER BY points DESC, "exactHits" DESC, users.name ASC
  `);

  async function loopNumberLocked(matchId, innings, over) {
    const open = await openPrediction(storeFor(matchId), matchId);
    if (!open) return true;
    if (innings < open.innings) return true;
    if (innings === open.innings && over < open.over) return true;
    return false;
  }

  async function place({ matchId, userId, innings, over, bucket }) {
    if (!BUCKETS.includes(bucket)) return { status: 400, error: "bucket must be 0-5, 6-10 or 11+" };
    const maxOver = matchId === "demo" ? 20 : 200;
    const maxInnings = matchId === "demo" ? 2 : 4;
    if (!Number.isInteger(innings) || innings < 1 || innings > maxInnings || !Number.isInteger(over) || over < 1 || over > maxOver) {
      return { status: 400, error: matchId === "demo" ? "innings must be 1 or 2 and over must be 1 to 20" : "innings and over are out of range" };
    }
    const store = storeFor(matchId);
    const open = await openPrediction(store, matchId);
    if (!open) return { status: 409, error: "No over is open for a prediction." };
    if (
      (await overStarted(store, matchId, open.loopNumber, innings, over)) ||
      (await loopNumberLocked(matchId, innings, over))
    ) {
      return { status: 409, error: "That over has already started. Predictions lock at the first ball." };
    }
    const now = new Date().toISOString();
    await upsert.run(matchId, userId, open.loopNumber, innings, over, bucket, now, now);
    return {
      status: 200,
      prediction: { loopNumber: open.loopNumber, innings, over, bucket, points: null, result: null },
    };
  }

  async function settleOver(matchId, loopNumber, innings, overNo, runs) {
    const actual = bucketForRuns(runs);
    const rows = await unsettled.all(matchId, loopNumber, innings, overNo + 1);
    const settled = await Promise.all(
      rows.map(async (row) => {
        const scored = scorePick(row.bucket, actual);
        await settleOne.run(scored.points, scored.result, row.id);
        return { userId: row.userId, bucket: row.bucket, points: scored.points, result: scored.result };
      })
    );
    return { actual, runs, settled };
  }

  async function settleAfterBall(ball) {
    const matchId = ball.matchId;
    const store = storeFor(matchId);
    const loopBalls = (await store.loopBallPayloads(matchId, ball.loopNumber)).filter(
      (row) =>
        row.delivery.innings === ball.delivery.innings &&
        row.delivery.overNo === ball.delivery.overNo
    );
    const legal = loopBalls.filter((row) => isLegalDelivery(row.delivery)).length;
    const snap = await store.snapshot(matchId);
    const target = snap.targetRuns || store.demoMatch.targetRuns;
    const maxBalls = inningsBallLimit(snap, store);
    const finishedInnings =
      ball.score.wickets >= 10 ||
      ball.score.legalBalls >= maxBalls ||
      (ball.delivery.innings === 2 && ball.score.runs >= target);
    if (legal < 6 && !finishedInnings) return null;
    const runs = loopBalls.reduce((sum, row) => sum + teamRuns(row.delivery), 0);
    return {
      loopNumber: ball.loopNumber,
      innings: ball.delivery.innings,
      over: ball.delivery.overNo + 1,
      ...(await settleOver(matchId, ball.loopNumber, ball.delivery.innings, ball.delivery.overNo, runs)),
    };
  }

  return {
    place,
    listUser: async (matchId, userId) => listUser.all(matchId, userId),
    leaderboard: async (matchId) =>
      (await leaderboard.all(matchId)).map((row) => ({
        userId: asNumber(row.userid ?? row.userId),
        name: row.name,
        points: asNumber(row.points),
        exactHits: asNumber(row.exacthits ?? row.exactHits),
        adjacentHits: asNumber(row.adjacenthits ?? row.adjacentHits),
      })),
    open: (matchId) => openPrediction(storeFor(matchId), matchId),
    settleAfterBall,
    async settleLiveMatch(matchId) {
      const store = storeFor(matchId);
      const balls = await store.loopBallPayloads(matchId, 1);
      const overs = new Map();
      for (const ball of balls) {
        const key = `${ball.delivery.innings}:${ball.delivery.overNo}`;
        if (!overs.has(key)) overs.set(key, []);
        overs.get(key).push(ball);
      }
      const settled = [];
      const keys = [...overs.keys()];
      for (let i = 0; i < keys.length; i += 1) {
        const overBalls = overs.get(keys[i]);
        const last = overBalls[overBalls.length - 1];
        const legal = overBalls.filter((row) => isLegalDelivery(row.delivery)).length;
        const isLastOver = i === keys.length - 1;
        if (legal < 6 && isLastOver) continue;
        const result = await settleAfterBall(last);
        if (result) settled.push(result);
      }
      return settled;
    },
  };
}

module.exports = { BUCKETS, bucketForRuns, scorePick, createPredictionStore, openPrediction };
