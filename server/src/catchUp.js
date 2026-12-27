const config = require("./config");

const MATCH_LOCK_KEY = 872314;

function catchUpEnabled() {
  return Boolean(process.env.VERCEL) || process.env.CATCH_UP_ENABLED === "true";
}

function createCatchUp({ liveDb, matchStore, commentary, getHub, settleAndBroadcast }) {
  let chain = Promise.resolve();

  function dueCount(lastCreatedAt) {
    if (!lastCreatedAt) return 1;
    const elapsed = Date.now() - Date.parse(lastCreatedAt);
    if (!Number.isFinite(elapsed) || elapsed < config.simulatorIntervalMs) return 0;
    return Math.min(config.catchUpMaxBalls, Math.floor(elapsed / config.simulatorIntervalMs));
  }

  async function emitDue(matchId) {
    const started = Date.now();
    const last = await matchStore.lastBallMeta(matchId);
    const due = dueCount(last && (last.createdAt || last.created_at));
    const emitted = [];
    try {
      for (let i = 0; i < due; i += 1) {
        if (i > 0 && Date.now() - started >= config.catchUpBudgetMs) break;
        const ball = await matchStore.emitNextBall(matchId, { reuseRuntime: i > 0 });
        const hub = getHub ? getHub() : null;
        if (hub) hub.broadcastBall(matchId, ball);
        if (commentary) await commentary.schedule(ball, hub || null);
        if (settleAndBroadcast) await settleAndBroadcast(ball);
        emitted.push(ball);
      }
    } finally {
      if (matchStore.forgetRuntime) matchStore.forgetRuntime();
    }
    return emitted;
  }

  async function withPostgresLock(fn) {
    if (!liveDb || liveDb.dialect !== "postgres") return fn();
    return liveDb.transaction(async (tx) => {
      await tx.prepare("SELECT pg_advisory_xact_lock(?)").get(MATCH_LOCK_KEY);
      return fn();
    });
  }

  function catchUpMatch(matchId) {
    if (!catchUpEnabled()) return Promise.resolve([]);
    const run = chain.then(() => withPostgresLock(() => emitDue(matchId)), () => withPostgresLock(() => emitDue(matchId)));
    chain = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  return { catchUpMatch, dueCount };
}

module.exports = { createCatchUp, catchUpEnabled, MATCH_LOCK_KEY };
