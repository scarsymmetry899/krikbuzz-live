const fs = require("fs");
const config = require("./config");
const { computeMatchState } = require("./scoring");

function loadDemoMatch() {
  return JSON.parse(fs.readFileSync(config.demoMatchPath, "utf8"));
}

function createMatchStore(liveDb, demoMatch, history) {
  const getRuntime = liveDb.prepare("SELECT * FROM match_runtime WHERE match_id = ?");
  const upsertRuntime = liveDb.prepare(`
    INSERT INTO match_runtime (match_id, last_seq, next_delivery_index, loop_number, oldest_seq)
    VALUES (@match_id, @last_seq, @next_delivery_index, @loop_number, @oldest_seq)
    ON CONFLICT(match_id) DO UPDATE SET
      last_seq = excluded.last_seq,
      next_delivery_index = excluded.next_delivery_index,
      loop_number = excluded.loop_number,
      oldest_seq = excluded.oldest_seq
  `);
  const ballsSince = liveDb.prepare(`
    SELECT payload FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC
  `);
  const currentLoopBalls = liveDb.prepare(`
    SELECT payload FROM balls WHERE match_id = ? AND loop_number = ? ORDER BY seq ASC
  `);
  let loopCache = null;
  const lastBallMetaStmt = liveDb.prepare(`
    SELECT seq, created_at AS "createdAt" FROM balls WHERE match_id = ? ORDER BY seq DESC LIMIT 1
  `);
  const emitBallAndRuntime =
    liveDb.dialect === "postgres"
      ? liveDb.prepare(`
    WITH ins AS (
      INSERT INTO balls (match_id, seq, loop_number, delivery_index, payload, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
      RETURNING seq
    )
    INSERT INTO match_runtime (match_id, last_seq, next_delivery_index, loop_number, oldest_seq)
    SELECT ?, (SELECT seq FROM ins), ?, ?, ?
    ON CONFLICT(match_id) DO UPDATE SET
      last_seq = excluded.last_seq,
      next_delivery_index = excluded.next_delivery_index,
      loop_number = excluded.loop_number,
      oldest_seq = excluded.oldest_seq
  `)
      : null;
  let cachedRuntime = null;

  async function ensureRuntime(matchId) {
    const row = await getRuntime.get(matchId);
    if (row) return row;
    await upsertRuntime.run({
      match_id: matchId,
      last_seq: 0,
      next_delivery_index: 0,
      loop_number: 1,
      oldest_seq: 1,
    });
    return getRuntime.get(matchId);
  }

  async function loopBallPayloads(matchId, loopNumber) {
    if (loopCache && loopCache.matchId === matchId && loopCache.loopNumber === loopNumber) {
      return loopCache.payloads.slice();
    }
    const payloads = (await currentLoopBalls.all(matchId, loopNumber)).map((row) => JSON.parse(row.payload));
    loopCache = { matchId, loopNumber, payloads };
    return payloads.slice();
  }

  function rememberLoopBall(matchId, loopNumber, payload, startingNewLoop) {
    if (startingNewLoop || !loopCache || loopCache.matchId !== matchId || loopCache.loopNumber !== loopNumber) {
      loopCache = { matchId, loopNumber, payloads: [payload] };
      return;
    }
    loopCache.payloads.push(payload);
  }

  async function loopDeliveries(matchId, loopNumber) {
    return loopBallPayloads(matchId, loopNumber);
  }

  async function snapshot(matchId) {
    const runtime = await ensureRuntime(matchId);
    const completedLoop = runtime.next_delivery_index >= demoMatch.deliveries.length;
    const loopBalls = await loopDeliveries(matchId, runtime.loop_number);
    const deliveries = loopBalls.map((ball) => ball.delivery);
    const state = computeMatchState(deliveries);
    const last = loopBalls[loopBalls.length - 1] || null;
    let status = "waiting";
    if (loopBalls.length > 0 && !completedLoop) status = "live";
    if (completedLoop) status = "loop-complete";
    return {
      id: matchId,
      sourceMatchId: demoMatch.sourceMatchId,
      label: demoMatch.label,
      replay: true,
      competition: demoMatch.competition,
      venue: demoMatch.venue,
      ground: demoMatch.ground,
      city: demoMatch.city,
      date: demoMatch.date,
      teams: demoMatch.teams,
      tossWinner: demoMatch.tossWinner,
      tossDecision: demoMatch.tossDecision,
      targetRuns: demoMatch.targetRuns,
      lastSeq: runtime.last_seq,
      oldestSeq: runtime.oldest_seq,
      loopNumber: runtime.loop_number,
      nextDeliveryIndex: runtime.next_delivery_index,
      deliveriesInLoop: demoMatch.deliveries.length,
      score: state.score,
      innings: state.innings,
      currentInnings: state.currentInnings,
      lastBall: last,
      status,
    };
  }

  async function listBallsSince(matchId, since) {
    return (await ballsSince.all(matchId, since)).map((row) => JSON.parse(row.payload));
  }

  async function loopDeliveriesUntil(matchId, loopNumber, seq) {
    return (await loopDeliveries(matchId, loopNumber)).filter((ball) => ball.seq <= seq);
  }

  async function lastBallMeta(matchId) {
    return lastBallMetaStmt.get(matchId);
  }

  function rememberRuntime(row) {
    cachedRuntime = row;
    return row;
  }

  function forgetRuntime() {
    cachedRuntime = null;
  }

  async function persistBall(matchId, seq, loopNumber, index, payload, nextDeliveryIndex, oldestSeq) {
    const createdAt = new Date().toISOString();
    const oldestAllowed = Math.max(1, seq - config.ballRetention + 1);
    const needsPrune = seq >= config.ballRetention;

    if (!needsPrune && liveDb.dialect === "postgres") {
      await emitBallAndRuntime.run(
        matchId,
        seq,
        loopNumber,
        index,
        JSON.stringify(payload),
        createdAt,
        matchId,
        nextDeliveryIndex,
        loopNumber,
        oldestSeq
      );
      return oldestSeq;
    }

    let oldest = oldestSeq;
    await liveDb.transaction(async (tx) => {
      const insert = tx.prepare(`
        INSERT INTO balls (match_id, seq, loop_number, delivery_index, payload, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      const pruneTx = tx.prepare(`
        DELETE FROM balls WHERE match_id = ? AND seq < ?
      `);
      const oldestTx = tx.prepare(`
        SELECT MIN(seq) AS oldest FROM balls WHERE match_id = ?
      `);
      const upsertTx = tx.prepare(`
        INSERT INTO match_runtime (match_id, last_seq, next_delivery_index, loop_number, oldest_seq)
        VALUES (@match_id, @last_seq, @next_delivery_index, @loop_number, @oldest_seq)
        ON CONFLICT(match_id) DO UPDATE SET
          last_seq = excluded.last_seq,
          next_delivery_index = excluded.next_delivery_index,
          loop_number = excluded.loop_number,
          oldest_seq = excluded.oldest_seq
      `);
      await insert.run(matchId, seq, loopNumber, index, JSON.stringify(payload), createdAt);
      if (needsPrune) {
        await pruneTx.run(matchId, oldestAllowed);
        const oldestRow = await oldestTx.get(matchId);
        oldest = (oldestRow && oldestRow.oldest) || seq;
      }
      await upsertTx.run({
        match_id: matchId,
        last_seq: seq,
        next_delivery_index: nextDeliveryIndex,
        loop_number: loopNumber,
        oldest_seq: oldest,
      });
    });
    return oldest;
  }

  async function emitNextBall(matchId, options = {}) {
    const runtime =
      options.reuseRuntime && cachedRuntime && cachedRuntime.match_id === matchId
        ? cachedRuntime
        : rememberRuntime(await ensureRuntime(matchId));
    let index = runtime.next_delivery_index;
    let loopNumber = runtime.loop_number;
    const startingNewLoop = index >= demoMatch.deliveries.length;
    if (startingNewLoop) {
      index = 0;
      loopNumber += 1;
    }

    const delivery = demoMatch.deliveries[index];
    const seq = runtime.last_seq + 1;
    const previous = startingNewLoop ? [] : (await loopDeliveries(matchId, loopNumber)).map((ball) => ball.delivery);
    const deliveries = [...previous, delivery];
    const state = computeMatchState(deliveries);

    const payload = {
      type: "ball",
      seq,
      matchId,
      loopNumber,
      deliveryIndex: index,
      replay: true,
      emittedAt: Date.now(),
      delivery,
      score: state.score,
      innings: state.innings,
      currentInnings: state.currentInnings,
    };
    payload.history = history.forBall(delivery, {
      ground: demoMatch.ground,
      targetRuns: demoMatch.targetRuns,
      score: state.score,
    });

    const nextIndex = index + 1;
    const wrapped = nextIndex >= demoMatch.deliveries.length;
    const nextDeliveryIndex = wrapped ? demoMatch.deliveries.length : nextIndex;
    const oldest = await persistBall(
      matchId,
      seq,
      loopNumber,
      index,
      payload,
      nextDeliveryIndex,
      runtime.oldest_seq || 1
    );
    rememberRuntime({
      match_id: matchId,
      last_seq: seq,
      next_delivery_index: nextDeliveryIndex,
      loop_number: loopNumber,
      oldest_seq: oldest,
    });
    rememberLoopBall(matchId, loopNumber, payload, startingNewLoop);
    return payload;
  }

  return {
    demoMatch,
    ensureRuntime,
    snapshot,
    listBallsSince,
    loopBallPayloads,
    loopDeliveriesUntil,
    lastBallMeta,
    emitNextBall,
    forgetRuntime,
  };
}

module.exports = { loadDemoMatch, createMatchStore };
