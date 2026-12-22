const config = require("./config");
const { openLiveDb, openHistoryDb } = require("./db");
const { createHistory } = require("./history");
const { loadDemoMatch, createMatchStore } = require("./matchStore");
const { createApp } = require("./app");

function start() {
  const liveDb = openLiveDb();
  const historyDb = openHistoryDb();
  const history = createHistory(historyDb);
  const demoMatch = loadDemoMatch();
  const matchStore = createMatchStore(liveDb, demoMatch, history);
  matchStore.ensureRuntime("demo");
  const { server, hub } = createApp({ liveDb, matchStore, history });

  let timer = null;
  if (config.simulatorEnabled) {
    timer = setInterval(() => {
      const ball = matchStore.emitNextBall("demo");
      hub.broadcastBall("demo", ball);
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
