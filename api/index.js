const { createRuntime } = require("../server/src/runtime");

let runtimePromise;

function getRuntime() {
  if (!runtimePromise) runtimePromise = createRuntime();
  return runtimePromise;
}

function restoreRequestUrl(req) {
  const candidates = [
    req.headers["x-forwarded-uri"],
    req.headers["x-vercel-original-url"],
    req.headers["x-invoke-path"],
    req.headers["x-matched-path"],
  ];
  for (const original of candidates) {
    if (typeof original !== "string" || !original.startsWith("/")) continue;
    if (original === "/api/index" || original.startsWith("/api/index?")) continue;
    req.url = original;
    return;
  }
}

module.exports = async function handler(req, res) {
  restoreRequestUrl(req);
  const runtime = await getRuntime();
  runtime.app(req, res);
};

module.exports.getRuntime = getRuntime;
