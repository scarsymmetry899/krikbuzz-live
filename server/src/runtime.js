const { openLiveDb, openHistoryDbAsync } = require("./db");
const { createHistory } = require("./history");
const { loadDemoMatch, createMatchStore } = require("./matchStore");
const { createApp } = require("./app");
const { createProvider } = require("./provider");
const { createCommentary } = require("./commentary");
const { createCatchUp } = require("./catchUp");
const { createLiveFeed } = require("./liveFeed");

async function createRuntime() {
  const liveDb = await openLiveDb();
  const historyDb = await openHistoryDbAsync();
  const history = createHistory(historyDb);
  const demoMatch = loadDemoMatch();
  const matchStore = createMatchStore(liveDb, demoMatch, history);
  await matchStore.ensureRuntime("demo");
  const provider = createProvider();
  const commentary = await createCommentary({ liveDb, history, matchStore, provider });
  commentary.prewarm();

  const live = {
    hub: null,
    settleAndBroadcast: async () => null,
  };
  const catchUp = createCatchUp({
    liveDb,
    matchStore,
    commentary,
    getHub: () => live.hub,
    settleAndBroadcast: (ball) => live.settleAndBroadcast(ball),
  });

  const liveFeed = createLiveFeed();
  const created = createApp({
    liveDb,
    matchStore,
    history,
    commentary,
    provider,
    catchUpMatch: (matchId) => catchUp.catchUpMatch(matchId),
    liveFeed,
  });
  live.hub = created.hub;
  live.settleAndBroadcast = created.settleAndBroadcast;

  return {
    liveDb,
    history,
    matchStore,
    commentary,
    provider,
    demoMatch,
    catchUpMatch: catchUp.catchUpMatch,
    ...created,
  };
}

module.exports = { createRuntime };
