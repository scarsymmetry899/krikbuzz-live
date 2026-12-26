/**
 * Generate validated AI commentary for the replay and write data/commentary_seed.json.
 * Requires GEMINI_API_KEY. The key is never written to the seed or the review report.
 */
const fs = require("fs");
const path = require("path");

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  if (!process.env.GEMINI_API_KEY) {
    console.error("GEMINI_API_KEY is not set. No seed file was written.");
    process.exit(1);
  }
  process.env.SIMULATOR_ENABLED = "false";
  process.env.COMMENTARY_TIMEOUT_MS = process.env.COMMENTARY_TIMEOUT_MS || "20000";
  process.env.COMMENTARY_PER_MINUTE = process.env.COMMENTARY_PER_MINUTE || "8";

  const { openLiveDb, openHistoryDb } = require("../server/src/db");
  const { createHistory } = require("../server/src/history");
  const { loadDemoMatch, createMatchStore } = require("../server/src/matchStore");
  const { createProvider } = require("../server/src/provider");
  const { createCommentary } = require("../server/src/commentary");
  const { FACTS_VERSION } = require("../server/src/facts");

  const liveDb = await openLiveDb();
  const history = createHistory(openHistoryDb());
  const matchStore = createMatchStore(liveDb, loadDemoMatch(), history);
  const commentary = await createCommentary({
    liveDb,
    history,
    matchStore,
    provider: createProvider(),
  });

  const out = path.resolve(__dirname, "../data/commentary_seed.json");
  const reportPath = path.resolve(__dirname, "../data/commentary_seed_report.json");
  const existing = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : { factsVersion: FACTS_VERSION, lines: [] };
  const byIndex = new Map((existing.lines || []).map((row) => [row.deliveryIndex, row]));
  const report = [];
  const perMinute = Number(process.env.COMMENTARY_PER_MINUTE || 8);
  let windowStart = Date.now();
  let windowCount = 0;

  for (let index = 0; index < matchStore.demoMatch.deliveries.length; index += 1) {
    const prepared = commentary.prepareLine(index);
    const prior = byIndex.get(index);
    if (prior && prior.source === "ai" && prior.templateHash === prepared.hash && existing.factsVersion === FACTS_VERSION) {
      report.push({
        deliveryIndex: index,
        event: prepared.opening,
        codeLine: prepared.written.text,
        aiLine: prior.text,
        rejections: [],
      });
      continue;
    }

    const rejections = [];
    let aiLine = null;
    for (let attempt = 1; attempt <= 3 && !aiLine; attempt += 1) {
      if (Date.now() - windowStart > 60000) {
        windowStart = Date.now();
        windowCount = 0;
      }
      if (windowCount >= perMinute) {
        await sleep(60000 - (Date.now() - windowStart) + 50);
        windowStart = Date.now();
        windowCount = 0;
      }
      windowCount += 1;
      try {
        const result = await commentary.rephrase(index, rejections[rejections.length - 1] || null);
        if (result.text) aiLine = result.text;
        else rejections.push(result.reason || "rejected");
      } catch (error) {
        rejections.push(error.message);
        if (error.status === 429 || error.status === 503) await sleep(1000 * 2 ** attempt);
      }
    }

    const row = {
      deliveryIndex: index,
      text: aiLine || prepared.written.text,
      source: aiLine ? "ai" : "fallback",
      templateHash: prepared.hash,
    };
    byIndex.set(index, row);
    const lines = [...byIndex.values()].sort((a, b) => a.deliveryIndex - b.deliveryIndex);
    fs.writeFileSync(out, JSON.stringify({ factsVersion: FACTS_VERSION, lines }, null, 2));
    report.push({
      deliveryIndex: index,
      event: prepared.opening,
      codeLine: prepared.written.text,
      aiLine: aiLine,
      rejections,
    });
    fs.writeFileSync(reportPath, JSON.stringify({ factsVersion: FACTS_VERSION, balls: report }, null, 2));
  }
  console.log(`Wrote seed and review report for ${report.length} balls`);
  await liveDb.close();
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
