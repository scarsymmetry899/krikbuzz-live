const config = require("./config");
const { openLiveDb, openHistoryDb } = require("./db");
const { createHistory } = require("./history");
const { loadDemoMatch, createMatchStore } = require("./matchStore");
const { createApp } = require("./app");
const { createProvider } = require("./provider");
const { createCommentary } = require("./commentary");

function start() {
  const liveDb = openLiveDb();
  const historyDb = openHistoryDb();
  const history = createHistory(historyDb);
  const demoMatch = loadDemoMatch();
  const matchStore = createMatchStore(liveDb, demoMatch, history);
  matchStore.ensureRuntime("demo");
  const provider = createProvider();
  const commentary = createCommentary({ liveDb, history, matchStore, provider });
  commentary.prewarm();
  const { server, hub, settleAndBroadcast } = createApp({ liveDb, matchStore, history, commentary, provider });

  let timer = null;
  if (config.simulatorEnabled) {
    timer = setInterval(() => {
      const ball = matchStore.emitNextBall("demo");
      hub.broadcastBall("demo", ball);
      commentary.schedule(ball, hub);
      settleAndBroadcast(ball);
    }, config.simulatorIntervalMs);
  }

  server.listen(config.port, () => {
    console.log(`Krikbuzz Live listening on http://localhost:${config.port}`);
    console.log(`Replay: ${demoMatch.label}`);
    console.log(`Simulator: ${config.simulatorEnabled ? `every ${config.simulatorIntervalMs} ms` : "off"}`);
  });

  function shutdown() {
    if (timer) clearInterval(timer);
    server.close(() => process.exit(0));
  }
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

if (require.main === module) {
  start();
}

module.exports = { start };
