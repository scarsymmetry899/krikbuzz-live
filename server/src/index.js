const config = require("./config");
const { createRuntime } = require("./runtime");

async function start() {
  const runtime = await createRuntime();
  const { server, hub, wss, liveDb, matchStore, commentary, settleAndBroadcast, demoMatch } = runtime;

  let timer = null;
  let emitting = false;
  let closing = false;
  if (config.simulatorEnabled) {
    timer = setInterval(() => {
      if (emitting || closing) return;
      emitting = true;
      matchStore
        .emitNextBall("demo")
        .then(async (ball) => {
          hub.broadcastBall("demo", ball);
          commentary.schedule(ball, hub);
          await settleAndBroadcast(ball);
        })
        .catch((error) => {
          if (!closing) console.error(error);
        })
        .finally(() => {
          emitting = false;
        });
    }, config.simulatorIntervalMs);
  }

  server.listen(config.port, () => {
    console.log(`Krikbuzz Live listening on http://localhost:${config.port}`);
    console.log(`Replay: ${demoMatch.label}`);
    console.log(`Storage: ${liveDb.dialect === "postgres" ? "Postgres" : `SQLite (${liveDb.liveDbPath})`}`);
    console.log(`Simulator: ${config.simulatorEnabled ? `every ${config.simulatorIntervalMs} ms` : "off"}`);
  });

  function shutdown() {
    if (closing) return;
    closing = true;
    if (timer) clearInterval(timer);
    for (const client of hub.clients) {
      try {
        client.ws.close();
      } catch {
        // The socket may already be closed.
      }
    }
    wss.close();
    server.close(() => {
      Promise.resolve(liveDb.close()).finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 2000).unref();
  }
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  return runtime;
}

if (require.main === module) {
  start().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = { start };
