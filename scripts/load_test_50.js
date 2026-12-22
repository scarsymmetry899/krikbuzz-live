#!/usr/bin/env node
/**
 * 50-client WebSocket load test. Reports real receive latency from emittedAt.
 * Usage: node scripts/load_test_50.js [baseUrl] [ballsToWatch]
 */
const { WebSocket } = require("../server/node_modules/ws");

const base = process.argv[2] || "http://127.0.0.1:3000";
const ballsToWatch = Number(process.argv[3] || 8);
const clientsWanted = 50;
const wsBase = base.replace("http", "ws");

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function main() {
  const health = await fetch(base + "/api/health").then((r) => r.json());
  if (health.status !== "ok") throw new Error("health check failed");
  const snap = await fetch(base + "/api/matches/demo").then((r) => r.json());
  const since = snap.lastSeq || 0;

  const latencies = [];
  const perClientCounts = Array(clientsWanted).fill(0);
  const seqsByClient = Array.from({ length: clientsWanted }, () => []);

  await Promise.all(
    Array.from({ length: clientsWanted }, (_, i) => {
      return new Promise((resolve, reject) => {
        const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=${since}`);
        const timer = setTimeout(() => {
          ws.close();
          resolve();
        }, Math.max(20000, ballsToWatch * 4000));
        ws.on("open", () => {});
        ws.on("message", (raw) => {
          const msg = JSON.parse(raw.toString());
          if (msg.type !== "ball") return;
          if (msg.seq <= since) return;
          const latency = Date.now() - Number(msg.emittedAt);
          latencies.push(latency);
          perClientCounts[i] += 1;
          seqsByClient[i].push(msg.seq);
          if (perClientCounts[i] >= ballsToWatch) {
            clearTimeout(timer);
            ws.close();
            resolve();
          }
        });
        ws.on("error", reject);
      });
    })
  );

  const under1s = latencies.filter((n) => n <= 1000).length;
  const report = {
    clients: clientsWanted,
    ballsWatchedPerClient: ballsToWatch,
    samples: latencies.length,
    latencyMs: {
      min: latencies.length ? Math.min(...latencies) : null,
      p50: percentile(latencies, 50),
      p95: percentile(latencies, 95),
      max: latencies.length ? Math.max(...latencies) : null,
    },
    withinOneSecond: under1s,
    withinOneSecondPct: latencies.length ? Math.round((under1s / latencies.length) * 1000) / 10 : 0,
    clientsMissingBalls: perClientCounts.filter((n) => n < ballsToWatch).length,
  };
  console.log(JSON.stringify(report, null, 2));
  if (report.clientsMissingBalls > 0 || report.latencyMs.max > 1000) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
