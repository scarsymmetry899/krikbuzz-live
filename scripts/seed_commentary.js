/**
 * Generate validated AI commentary for all 233 replay deliveries and write
 * data/commentary_seed.json. Requires GEMINI_API_KEY. The key is never written
 * to the seed file. Run only when you choose to.
 */
const fs = require("fs");
const path = require("path");

async function main() {
  if (!process.env.GEMINI_API_KEY) {
    console.error("GEMINI_API_KEY is not set. No seed file was written.");
    process.exit(1);
  }
  process.env.SIMULATOR_ENABLED = "false";
  process.env.COMMENTARY_PER_MINUTE = process.env.COMMENTARY_PER_MINUTE || "8";
  const { openLiveDb, openHistoryDb } = require("../server/src/db");
  const { createHistory } = require("../server/src/history");
  const { loadDemoMatch, createMatchStore } = require("../server/src/matchStore");
  const { createProvider } = require("../server/src/provider");
  const { createCommentary } = require("../server/src/commentary");
  const { FACTS_VERSION } = require("../server/src/facts");

  const liveDb = openLiveDb();
  const history = createHistory(openHistoryDb());
  const matchStore = createMatchStore(liveDb, loadDemoMatch(), history);
  const provider = createProvider();
  const commentary = createCommentary({ liveDb, history, matchStore, provider });
  const lines = [];
  for (let index = 0; index < matchStore.demoMatch.deliveries.length; index += 1) {
    const line = await commentary.wordIndex(index);
    lines.push({
      deliveryIndex: index,
      text: line.text,
      source: line.source === "cache" ? "ai" : line.source,
    });
    if (line.source !== "ai" && line.source !== "cache") {
      console.error(`Delivery ${index} did not get a validated AI line.`);
    }
  }
  const out = path.resolve(__dirname, "../data/commentary_seed.json");
  fs.writeFileSync(out, JSON.stringify({ factsVersion: FACTS_VERSION, lines }, null, 2));
  console.log(`Wrote ${lines.length} lines to data/commentary_seed.json`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
