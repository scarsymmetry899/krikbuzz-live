#!/usr/bin/env node
/**
 * Reconnect check against a running server.
 * Usage: node scripts/reconnect_test.js [baseUrl]
 */
const { WebSocket } = require("../server/node_modules/ws");

const base = process.argv[2] || "http://127.0.0.1:3000";
const wsBase = base.replace("http", "ws");

function getJson(path) {
  return fetch(base + path).then(async (res) => {
    if (!res.ok) throw new Error(`${path} -> ${res.status}`);
    return res.json();
  });
}

function collectUntilCaughtUp(since) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=${since}`);
    const balls = [];
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error("timed out waiting for caught_up"));
    }, 15000);
    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === "ball") balls.push(msg.seq);
      if (msg.type === "caught_up") {
        clearTimeout(timer);
        ws.close();
        resolve(balls);
      }
    });
    ws.on("error", reject);
  });
}

async function main() {
  const before = await getJson("/api/matches/demo");
  const since = Math.max(0, before.lastSeq - 3);
  await new Promise((r) => setTimeout(r, 3500));
  const after = await getJson("/api/matches/demo");
  const replayed = await collectUntilCaughtUp(since);
  const expected = [];
  for (let seq = since + 1; seq <= after.lastSeq; seq += 1) expected.push(seq);
  // Balls that arrived after the HTTP snapshot are allowed if they continue the sequence.
  const unique = new Set(replayed);
  const gaps = [];
  for (let i = 1; i < replayed.length; i += 1) {
    if (replayed[i] !== replayed[i - 1] + 1) gaps.push([replayed[i - 1], replayed[i]]);
  }
  const missing = expected.filter((seq) => !unique.has(seq));
  const duplicates = replayed.length !== unique.size;
  const ordered = replayed.every((seq, i) => i === 0 || seq > replayed[i - 1]);

  const result = {
    since,
    lastSeqBeforeWait: before.lastSeq,
    lastSeqAfterWait: after.lastSeq,
    replayed,
    missing,
    duplicates,
    gaps,
    ordered,
    ok: missing.length === 0 && !duplicates && gaps.length === 0 && ordered && replayed[0] === since + 1,
  };
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
