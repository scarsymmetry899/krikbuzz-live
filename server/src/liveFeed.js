const HEADER_URL = "https://site.web.api.espn.com/apis/v2/scoreboard/header?sport=cricket";
const USER_AGENT = "Mozilla/5.0";
const LIST_TTL_MS = 30_000;
const MATCH_TTL_MS = 8_000;
const FETCH_TIMEOUT_MS = 8_000;

const WICKET_TYPES = new Set([
  "bowled",
  "caught",
  "caught and bowled",
  "lbw",
  "stumped",
  "run out",
  "hit wicket",
  "obstructing the field",
  "hit the ball twice",
  "retired out",
]);

function espnMatchId(leagueId, eventId) {
  return `espn:${leagueId}:${eventId}`;
}

function parseMatchId(matchId) {
  const raw = String(matchId || "");
  if (raw === "demo") return { kind: "demo", id: "demo" };
  const match = /^espn:([^:]+):([^:]+)$/.exec(raw);
  if (!match) return null;
  return { kind: "espn", id: raw, leagueId: match[1], eventId: match[2] };
}

function isEspnMatchId(matchId) {
  return Boolean(parseMatchId(matchId)?.kind === "espn");
}

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function text(value) {
  return value == null ? "" : String(value).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function athleteName(node) {
  if (!node) return "";
  const athlete = node.athlete || node;
  return text(athlete.displayName || athlete.name || athlete.fullName || athlete.shortName);
}

function athleteId(node) {
  if (!node) return null;
  const athlete = node.athlete || node;
  return athlete.id != null ? String(athlete.id) : null;
}

function oversFromEspn(value) {
  if (value == null || value === "") return { overs: "0.0", legalBalls: 0 };
  const raw = String(value);
  const [oversPart, ballsPart] = raw.split(".");
  const overs = num(oversPart);
  const balls = num(ballsPart);
  return { overs: `${overs}.${balls}`, legalBalls: overs * 6 + balls };
}

function parseScoreText(score) {
  const raw = text(score);
  if (!raw) return { runs: 0, wickets: 0, overs: "0.0", legalBalls: 0 };
  const match = /^(\d+)(?:\/(\d+))?(?:\s*\(([\d.]+))?/.exec(raw);
  if (!match) return { runs: num(raw), wickets: 0, overs: "0.0", legalBalls: 0 };
  const parsedOvers = oversFromEspn(match[3] || "0.0");
  return {
    runs: num(match[1]),
    wickets: match[2] == null ? 0 : num(match[2]),
    overs: parsedOvers.overs,
    legalBalls: parsedOvers.legalBalls,
  };
}

function competitorView(competitor) {
  const team = competitor.team || {};
  return {
    id: String(competitor.id || team.id || ""),
    name: text(team.displayName || competitor.displayName || competitor.name),
    shortName: text(team.abbreviation || competitor.abbreviation || team.shortDisplayName),
    score: text(competitor.score),
    homeAway: competitor.homeAway || null,
    winner: Boolean(competitor.winner),
    logo: team.logo || competitor.logo || team.logos?.[0]?.href || null,
  };
}

function isInternational(event, leagueName) {
  const classId = num(event?.class?.internationalClassId);
  if (classId > 0) return true;
  const blob = `${leagueName || ""} ${event?.name || ""} ${event?.class?.name || ""}`.toLowerCase();
  return /\b(t20i|odi|test|tour of|internationals?)\b/.test(blob);
}

function isMajor(event, leagueName) {
  if (isInternational(event, leagueName)) return true;
  const blob = `${leagueName || ""} ${event?.class?.generalClassCard || ""}`.toLowerCase();
  return /\b(ipl|big bash|bbl|vijay hazare|ranji|the hundred|sa20|ilt20|psl|cpl|wpl)\b/.test(blob);
}

function statusRank(status) {
  if (status === "in") return 0;
  if (status === "pre") return 1;
  return 2;
}

function normalizeHeaderEvent(event, league) {
  const leagueId = String(league.id);
  const eventId = String(event.id);
  const status = event.status || event.fullStatus?.type?.state || "pre";
  const competitors = (event.competitors || []).map(competitorView);
  return {
    id: espnMatchId(leagueId, eventId),
    leagueId,
    eventId,
    leagueName: text(league.name || league.shortName),
    name: text(event.name),
    shortName: text(event.shortName || event.name),
    status,
    statusDetail: text(event.fullStatus?.type?.description || event.summary || status),
    summary: text(event.summary || event.fullStatus?.summary),
    startDate: event.date || event.startDate || null,
    competitors,
    venue: text(event.location),
    international: isInternational(event, league.name),
    major: isMajor(event, league.name),
    replay: false,
    label: text(event.shortName || event.name),
  };
}

function extractHeaderMatches(payload) {
  const matches = [];
  for (const sport of payload?.sports || []) {
    for (const league of sport.leagues || []) {
      for (const event of league.events || []) {
        if (!event?.id || !league?.id) continue;
        matches.push(normalizeHeaderEvent(event, league));
      }
    }
  }
  return matches;
}

function sortMatches(matches) {
  return [...matches].sort((a, b) => {
    const statusDiff = statusRank(a.status) - statusRank(b.status);
    if (statusDiff) return statusDiff;
    const majorDiff = Number(b.major) - Number(a.major);
    if (majorDiff) return majorDiff;
    const intlDiff = Number(b.international) - Number(a.international);
    if (intlDiff) return intlDiff;
    return String(a.startDate || "").localeCompare(String(b.startDate || ""));
  });
}

function demoListItem(demoSnap) {
  return {
    id: "demo",
    leagueId: null,
    eventId: null,
    leagueName: demoSnap?.competition || "Indian Premier League",
    name: "IPL Live Replay",
    shortName: "Demo Replay",
    status: "in",
    statusDetail: "Replay",
    summary: demoSnap?.label || "Replay of the IPL 2026 final",
    startDate: demoSnap?.date || "2026-05-31",
    competitors: (demoSnap?.teams || []).map((name) => ({
      id: name,
      name,
      shortName: name,
      score: "",
      homeAway: null,
      winner: false,
    })),
    venue: demoSnap?.venue || "",
    international: false,
    major: true,
    replay: true,
    label: demoSnap?.label || "Replay of the IPL 2026 final",
    teams: demoSnap?.teams || [],
    score: demoSnap?.score || null,
    lastSeq: demoSnap?.lastSeq || 0,
  };
}

function combineMatchList(espnMatches, demoSnap) {
  const sorted = sortMatches(espnMatches);
  const live = sorted.filter((row) => row.status === "in");
  const rest = sorted.filter((row) => row.status !== "in");
  return [...live, demoListItem(demoSnap), ...rest];
}

function noteByType(notes, type) {
  return (notes || []).find((note) => note.type === type)?.text || "";
}

function parseToss(notes) {
  const raw = noteByType(notes, "toss");
  if (!raw) return { tossWinner: null, tossDecision: null };
  const decision = /\bfield/i.test(raw) ? "field" : /\bbat/i.test(raw) ? "bat" : null;
  const winner = raw.split(",")[0].trim() || null;
  return { tossWinner: winner, tossDecision: decision };
}

function playTypeName(item) {
  return text(item?.playType?.description).toLowerCase();
}

function dismissalType(item) {
  const dismissal = item?.dismissal || {};
  if (!dismissal.dismissal) return null;
  const raw = text(dismissal.type).toLowerCase();
  if (WICKET_TYPES.has(raw)) return raw;
  if (raw.includes("caught and bowled") || raw === "c & b") return "caught and bowled";
  if (raw.includes("caught")) return "caught";
  if (raw.includes("bowled")) return "bowled";
  if (raw.includes("lbw")) return "lbw";
  if (raw.includes("stump")) return "stumped";
  if (raw.includes("run out")) return "run out";
  if (raw.includes("hit wicket")) return "hit wicket";
  return raw || "caught";
}

function isDeliveryItem(item) {
  if (!item) return false;
  if (item.over && (item.batsman || item.bowler || item.shortText)) return true;
  const kind = playTypeName(item);
  return Boolean(kind && item.shortText);
}

function normalizeBall(item, index, teams) {
  const kind = playTypeName(item);
  const scoreValue = num(item.scoreValue);
  const over = item.over || {};
  const inningsInfo = item.innings || {};
  const innings = num(inningsInfo.number || item.period || 1, 1);
  const overNumber = num(over.number, 1);
  const ballInOver = num(over.ball, 1);
  const battingTeam = text(item.batsman?.team?.displayName || item.team?.displayName || teams[0]);
  const bowlingTeam = text(item.bowler?.team?.displayName || teams.find((name) => name !== battingTeam) || teams[1]);
  const wicketType = dismissalType(item);
  const dismissedName = wicketType ? athleteName(item.dismissal?.batsman) || athleteName(item.batsman) : null;

  let wides = 0;
  let noballs = 0;
  let byes = 0;
  let legbyes = 0;
  let runsOffBat = 0;
  if (kind.includes("wide")) {
    wides = Math.max(1, scoreValue);
  } else if (kind.includes("no ball") || kind.includes("noball")) {
    noballs = 1;
    runsOffBat = Math.max(0, scoreValue - 1);
  } else if (kind.includes("leg bye")) {
    legbyes = scoreValue;
  } else if (kind === "bye" || kind.includes("bye")) {
    byes = scoreValue;
  } else if (kind === "out" && scoreValue === 0) {
    runsOffBat = 0;
  } else {
    runsOffBat = scoreValue;
  }
  const extras = wides + noballs + byes + legbyes;

  const striker = athleteName(item.batsman) || "";
  const nonStriker = athleteName(item.otherBatsman) || "";
  const bowler = athleteName(item.bowler) || "";
  const commentaryText = text(item.text) || text(item.shortText);
  const seq = num(item.sequence, index + 1);

  return {
    type: "ball",
    seq,
    matchId: null,
    loopNumber: 1,
    deliveryIndex: index,
    replay: false,
    emittedAt: item.bbbTimestamp || Date.parse(item.date) || Date.now(),
    delivery: {
      innings,
      overNo: Math.max(0, overNumber - 1),
      deliveryInOver: ballInOver,
      battingTeam,
      bowlingTeam,
      striker,
      nonStriker,
      bowler,
      strikerId: athleteId(item.batsman),
      nonStrikerId: athleteId(item.otherBatsman),
      bowlerId: athleteId(item.bowler),
      runsOffBat,
      extras,
      wides,
      noballs,
      byes,
      legbyes,
      penalty: 0,
      wicketType,
      playerDismissed: dismissedName,
      playerDismissedId: wicketType ? athleteId(item.dismissal?.batsman) || athleteId(item.batsman) : null,
      fielder1: athleteName(item.dismissal?.fielder) || null,
    },
    commentary: commentaryText
      ? { text: commentaryText, source: "espn", shortText: text(item.shortText) }
      : null,
    espn: {
      shortText: text(item.shortText),
      playType: kind,
      homeScore: item.homeScore,
      awayScore: item.awayScore,
    },
  };
}

function normalizePlayByPlay(payload, matchId, teams = []) {
  const items = payload?.commentary?.items || [];
  const deliveries = items.filter(isDeliveryItem);
  deliveries.sort((a, b) => num(a.sequence) - num(b.sequence));
  return deliveries.map((item, index) => {
    const ball = normalizeBall(item, index, teams);
    ball.matchId = matchId;
    return ball;
  });
}

function statsMap(linescore) {
  const stats = (((linescore?.statistics || {}).categories || [])[0] || {}).stats || [];
  const map = {};
  for (const row of stats) map[row.name] = row.displayValue ?? row.value;
  return map;
}

function extrasFromLinescore(linescore, matchcard) {
  const stats = statsMap(linescore);
  const extras = {
    wides: num(stats.wides),
    noballs: num(stats.noballs),
    byes: num(stats.byes),
    legbyes: num(stats.legbyes),
    penalty: num(stats.penalty),
    total: num(stats.extras),
  };
  if (!extras.total && matchcard?.extras) {
    extras.total = num((String(matchcard.extras).match(/(\d+)/) || [])[1]);
  }
  if (!extras.total) {
    extras.total = extras.wides + extras.noballs + extras.byes + extras.legbyes + extras.penalty;
  }
  return extras;
}

function battingFromCard(card) {
  return (card?.playerDetails || [])
    .filter((row) => text(row.playerName) && (text(row.runs) !== "" || text(row.dismissal)))
    .map((row) => {
      const dismissal = text(row.dismissal);
      const out = Boolean(dismissal) && !/^not out$/i.test(dismissal);
      const balls = num(row.ballsFaced);
      const runs = num(row.runs);
      return {
        name: text(row.playerName),
        id: row.playerID != null ? String(row.playerID) : null,
        runs,
        balls,
        fours: num(row.fours),
        sixes: num(row.sixes),
        strikeRate: balls ? Math.round((runs * 10000) / balls) / 100 : 0,
        out,
        dismissal: dismissal || (out ? "out" : "not out"),
      };
    });
}

function bowlingFromCard(card) {
  return (card?.playerDetails || [])
    .filter((row) => text(row.playerName))
    .map((row) => {
      const parsed = oversFromEspn(row.overs || "0.0");
      const runs = num(row.conceded);
      return {
        name: text(row.playerName),
        id: row.playerID != null ? String(row.playerID) : null,
        legalBalls: parsed.legalBalls,
        overs: parsed.overs,
        maidens: num(row.maidens),
        runs,
        wickets: num(row.wickets),
        economy: num(row.economyRate) || (parsed.legalBalls ? Math.round((runs * 6 * 100) / parsed.legalBalls) / 100 : 0),
        wides: 0,
        noballs: 0,
      };
    });
}

function fowFromLinescore(linescore) {
  return (linescore?.fow || []).map((row) => ({
    wicket: num(row.wicketNumber),
    runs: num(row.runs),
    overs: String(row.wicketOver ?? ""),
    player: text(row.athlete?.displayName || row.athlete?.name),
  }));
}

function cardsByInnings(matchcards) {
  const map = new Map();
  for (const card of matchcards || []) {
    const innings = num(card.inningsNumber, 1);
    if (!map.has(innings)) map.set(innings, {});
    const slot = map.get(innings);
    const headline = text(card.headline).toLowerCase();
    if (headline.includes("batt")) slot.batting = card;
    else if (headline.includes("bowl")) slot.bowling = card;
    else if (headline.includes("partner")) slot.partnerships = card;
  }
  return map;
}

function inningsFromSummary(summary, balls) {
  const { computeMatchState } = require("./scoring");
  if (balls.length) {
    const state = computeMatchState(balls.map((ball) => ball.delivery));
    const cards = cardsByInnings(summary?.matchcards);
    const competition = summary?.header?.competitions?.[0];
    for (const innings of state.innings) {
      const card = cards.get(innings.innings);
      if (card?.batting) {
        const batting = battingFromCard(card.batting);
        if (batting.length) innings.batting = batting;
        innings.extras = extrasFromLinescore(null, card.batting);
      }
      if (card?.bowling) {
        const bowling = bowlingFromCard(card.bowling);
        if (bowling.length) innings.bowling = bowling;
      }
      for (const competitor of competition?.competitors || []) {
        const linescore = (competitor.linescores || []).find(
          (row) => num(row.period) === innings.innings && row.isBatting
        );
        if (!linescore) continue;
        if (linescore.fow) innings.fallOfWickets = fowFromLinescore(linescore);
        innings.extras = extrasFromLinescore(linescore, card?.batting);
        if (linescore.runs != null) innings.runs = num(linescore.runs, innings.runs);
        if (linescore.wickets != null) innings.wickets = num(linescore.wickets, innings.wickets);
        if (linescore.overs != null) {
          const parsed = oversFromEspn(linescore.overs);
          innings.overs = parsed.overs;
          innings.legalBalls = parsed.legalBalls;
        }
      }
    }
    return state;
  }

  const competition = summary?.header?.competitions?.[0];
  const competitors = competition?.competitors || [];
  const cards = cardsByInnings(summary?.matchcards);
  const innings = [];
  const periods = new Set();
  for (const competitor of competitors) {
    for (const linescore of competitor.linescores || []) {
      if (linescore.isBatting || num(linescore.runs) || num(linescore.wickets) || (linescore.overs && linescore.overs !== 0)) {
        periods.add(num(linescore.period, 1));
      }
    }
  }
  for (const inningsNumber of [...periods].sort((a, b) => a - b)) {
    const battingSide = competitors.find((competitor) =>
      (competitor.linescores || []).some((row) => num(row.period) === inningsNumber && row.isBatting)
    );
    const bowlingSide = competitors.find((competitor) => competitor !== battingSide);
    const linescore = (battingSide?.linescores || []).find((row) => num(row.period) === inningsNumber) || {};
    const parsed = oversFromEspn(linescore.overs || "0.0");
    const card = cards.get(inningsNumber) || {};
    const runs = num(linescore.runs);
    innings.push({
      innings: inningsNumber,
      battingTeam: text(battingSide?.team?.displayName),
      bowlingTeam: text(bowlingSide?.team?.displayName),
      runs,
      wickets: num(linescore.wickets),
      legalBalls: parsed.legalBalls,
      overs: parsed.overs,
      runRate: parsed.legalBalls ? Math.round((runs * 6 * 100) / parsed.legalBalls) / 100 : 0,
      extras: extrasFromLinescore(linescore, card.batting),
      batting: battingFromCard(card.batting),
      bowling: bowlingFromCard(card.bowling),
      fallOfWickets: fowFromLinescore(linescore),
      current: { striker: null, nonStriker: null, bowler: null },
    });
  }
  const current = innings[innings.length - 1] || null;
  return {
    innings,
    currentInnings: current ? current.innings : 0,
    score: current
      ? {
          battingTeam: current.battingTeam,
          bowlingTeam: current.bowlingTeam,
          runs: current.runs,
          wickets: current.wickets,
          overs: current.overs,
          legalBalls: current.legalBalls,
          runRate: current.runRate,
        }
      : {
          battingTeam: text(competitors[0]?.team?.displayName) || null,
          bowlingTeam: text(competitors[1]?.team?.displayName) || null,
          runs: 0,
          wickets: 0,
          overs: "0.0",
          legalBalls: 0,
          runRate: 0,
        },
  };
}

function squadsFromSummary(summary) {
  const squads = [];
  if (Array.isArray(summary?.squads) && summary.squads.length) {
    for (const squad of summary.squads) {
      squads.push({
        team: text(squad.team?.displayName || squad.team?.name),
        players: (squad.athletes || []).map((player) => ({
          id: player.id != null ? String(player.id) : null,
          name: text(player.displayName || player.name),
          captain: Boolean(player.captain),
          keeper: Boolean(player.keeper),
          role: text(player.position?.name || player.position?.abbreviation),
        })),
      });
    }
    return squads;
  }
  for (const roster of summary?.rosters || []) {
    squads.push({
      team: text(roster.team?.displayName),
      players: (roster.roster || []).map((row) => ({
        id: row.athlete?.id != null ? String(row.athlete.id) : null,
        name: text(row.athlete?.displayName || row.athlete?.name),
        captain: Boolean(row.captain),
        keeper: Boolean(row.athlete?.keeper),
        role: text(row.athlete?.position?.name),
      })),
    });
  }
  return squads;
}

function currentPlayers(balls, summary) {
  const last = balls[balls.length - 1];
  const situation = summary?.situation || {};
  const fromSituation = {
    striker: text(situation.batsman?.athlete?.displayName) || null,
    nonStriker: text(situation.otherBatsman?.athlete?.displayName) || null,
    bowler: text(situation.bowler?.athlete?.displayName) || null,
  };
  if (last) {
    return {
      striker: last.delivery.striker || fromSituation.striker,
      nonStriker: last.delivery.nonStriker || fromSituation.nonStriker,
      bowler: last.delivery.bowler || fromSituation.bowler,
    };
  }
  return fromSituation;
}

function targetFromSummary(summary, state) {
  const competition = summary?.header?.competitions?.[0];
  for (const competitor of competition?.competitors || []) {
    for (const linescore of competitor.linescores || []) {
      if (num(linescore.target) > 0) return num(linescore.target);
    }
  }
  const maxOvers = maxOversFromSummary(summary);
  if (!maxOvers) return null;
  const first = (state.innings || []).find((row) => row.innings === 1);
  if (first && state.currentInnings >= 2) return first.runs + 1;
  return null;
}

function maxOversFromSummary(summary) {
  const header = summary?.header || {};
  const competition = header.competitions?.[0] || {};
  const notes = noteByType(summary?.notes, "matchdays");
  const blob = `${notes} ${header.description || ""} ${header.league?.name || ""} ${competition.class?.generalClassCard || ""}`;
  if (/test/i.test(blob) && !/t20/i.test(blob)) return null;
  if (/50-over|odi|list a|vijay hazare/i.test(blob)) return 50;
  if (/20-over|t20/i.test(blob)) return 20;
  if (competition.limitedOvers) return num(competition.limitedOvers) || 20;
  return 20;
}

function normalizeSnapshot({ matchId, leagueId, eventId, summary, balls, headerMatch }) {
  const header = summary?.header || {};
  const competition = header.competitions?.[0] || {};
  const competitors = (competition.competitors || []).map(competitorView);
  const teams = competitors.map((row) => row.name).filter(Boolean);
  const state = inningsFromSummary(summary, balls);
  const lastBall = balls[balls.length - 1] || null;
  const current = currentPlayers(balls, summary);
  if (state.innings.length) {
    const innings = state.innings.find((row) => row.innings === state.currentInnings) || state.innings[state.innings.length - 1];
    innings.current = current;
  }
  const statusState = competition.status?.type?.state || headerMatch?.status || (balls.length ? "in" : "pre");
  const toss = parseToss(summary?.notes);
  const venue = text(summary?.gameInfo?.venue?.fullName || headerMatch?.venue);
  const city = text(summary?.gameInfo?.venue?.address?.city);
  const targetRuns = targetFromSummary(summary, state);
  const maxOvers = maxOversFromSummary(summary);
  let status = "waiting";
  if (statusState === "pre") status = "scheduled";
  else if (statusState === "post") status = "complete";
  else if (statusState === "in") status = "live";

  return {
    id: matchId,
    source: "espn",
    leagueId: String(leagueId),
    eventId: String(eventId),
    sourceMatchId: String(eventId),
    label: text(header.description || header.name || headerMatch?.name),
    replay: false,
    competition: text(header.league?.name || headerMatch?.leagueName),
    venue,
    ground: venue,
    city,
    date: (competition.date || headerMatch?.startDate || "").slice(0, 10),
    startDate: competition.date || headerMatch?.startDate || null,
    teams,
    competitors,
    tossWinner: toss.tossWinner,
    tossDecision: toss.tossDecision,
    targetRuns,
    maxOvers,
    lastSeq: lastBall ? lastBall.seq : 0,
    oldestSeq: balls[0] ? balls[0].seq : 0,
    loopNumber: 1,
    nextDeliveryIndex: balls.length,
    deliveriesInLoop: balls.length,
    score: state.score,
    innings: state.innings,
    currentInnings: state.currentInnings || (status === "scheduled" ? 0 : 1),
    lastBall,
    status,
    statusDetail: text(competition.status?.type?.description || headerMatch?.statusDetail),
    summary: text(competition.status?.summary || header.title || headerMatch?.summary),
    current,
    squads: squadsFromSummary(summary),
    preMatchNote:
      status === "scheduled"
        ? text(competition.status?.summary) || "The first ball has not been bowled yet."
        : null,
  };
}

function normalizeScorecard(snapshot) {
  return {
    matchId: snapshot.id,
    status: snapshot.status,
    innings: snapshot.innings,
    squads: snapshot.squads,
    preMatchNote: snapshot.preMatchNote,
  };
}

async function defaultFetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) {
      const error = new Error(`ESPN ${response.status} for ${url}`);
      error.status = response.status;
      throw error;
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function createLiveFeed(options = {}) {
  const fetchJson = options.fetchJson || defaultFetchJson;
  const now = options.now || (() => Date.now());
  const listTtl = options.listTtlMs ?? LIST_TTL_MS;
  const matchTtl = options.matchTtlMs ?? MATCH_TTL_MS;
  const cache = {
    list: { at: 0, value: null, pending: null },
    summary: new Map(),
    playbyplay: new Map(),
  };

  async function cached(bucket, key, ttl, loader) {
    const store = bucket instanceof Map ? bucket : null;
    const entry = store ? store.get(key) : bucket;
    const stamp = now();
    if (entry?.value && stamp - entry.at < ttl) return entry.value;
    if (entry?.pending) return entry.pending;
    const pending = loader()
      .then((value) => {
        const next = { at: now(), value, pending: null };
        if (store) store.set(key, next);
        else Object.assign(bucket, next);
        return value;
      })
      .catch((error) => {
        if (entry?.value) {
          const next = { at: entry.at, value: entry.value, pending: null };
          if (store) store.set(key, next);
          else Object.assign(bucket, next);
          return entry.value;
        }
        if (store) store.delete(key);
        else Object.assign(bucket, { at: 0, value: null, pending: null });
        throw error;
      });
    if (store) store.set(key, { ...(entry || {}), pending });
    else bucket.pending = pending;
    return pending;
  }

  async function fetchHeader() {
    return cached(cache.list, "list", listTtl, async () => {
      const payload = await fetchJson(HEADER_URL);
      return extractHeaderMatches(payload);
    });
  }

  async function fetchSummary(leagueId, eventId) {
    const key = `${leagueId}:${eventId}`;
    return cached(cache.summary, key, matchTtl, () =>
      fetchJson(`https://site.web.api.espn.com/apis/site/v2/sports/cricket/${encodeURIComponent(leagueId)}/summary?event=${encodeURIComponent(eventId)}`)
    );
  }

  async function fetchPlayByPlay(leagueId, eventId) {
    const key = `${leagueId}:${eventId}`;
    return cached(cache.playbyplay, key, matchTtl, async () => {
      const first = await fetchJson(
        `https://site.web.api.espn.com/apis/site/v2/sports/cricket/${encodeURIComponent(leagueId)}/playbyplay?event=${encodeURIComponent(eventId)}&limit=500`
      );
      const pageCount = num(first?.commentary?.pageCount, 1);
      if (pageCount <= 1) return first;
      const pages = await Promise.all(
        Array.from({ length: pageCount - 1 }, (_, index) =>
          fetchJson(
            `https://site.web.api.espn.com/apis/site/v2/sports/cricket/${encodeURIComponent(leagueId)}/playbyplay?event=${encodeURIComponent(eventId)}&limit=500&page=${index + 2}`
          )
        )
      );
      const items = [...(first.commentary?.items || [])];
      for (const page of pages) items.push(...(page.commentary?.items || []));
      return {
        commentary: {
          ...(first.commentary || {}),
          items,
          count: items.length,
          pageCount: 1,
          pageSize: items.length,
        },
      };
    });
  }

  async function listMatches(demoSnap) {
    try {
      const espnMatches = await fetchHeader();
      return combineMatchList(espnMatches, demoSnap);
    } catch (error) {
      return [demoListItem(demoSnap)];
    }
  }

  async function loadMatch(matchId) {
    const parsed = parseMatchId(matchId);
    if (!parsed || parsed.kind !== "espn") {
      const error = new Error("match not found");
      error.status = 404;
      throw error;
    }
    const [summary, playbyplay, headerMatches] = await Promise.all([
      fetchSummary(parsed.leagueId, parsed.eventId),
      fetchPlayByPlay(parsed.leagueId, parsed.eventId).catch(() => ({ commentary: { items: [] } })),
      fetchHeader().catch(() => []),
    ]);
    const headerMatch = headerMatches.find((row) => row.id === matchId) || null;
    const teams = ((summary?.header?.competitions?.[0]?.competitors || []).map((row) => text(row.team?.displayName))).filter(Boolean);
    const balls = normalizePlayByPlay(playbyplay, matchId, teams);
    const snapshot = normalizeSnapshot({
      matchId,
      leagueId: parsed.leagueId,
      eventId: parsed.eventId,
      summary,
      balls,
      headerMatch,
    });
    for (const ball of balls) {
      ball.score = snapshot.score;
    }
    return { parsed, summary, playbyplay, balls, snapshot };
  }

  function clearCache() {
    cache.list = { at: 0, value: null, pending: null };
    cache.summary.clear();
    cache.playbyplay.clear();
  }

  return {
    listMatches,
    loadMatch,
    fetchHeader,
    fetchSummary,
    fetchPlayByPlay,
    clearCache,
    parseMatchId,
  };
}

module.exports = {
  HEADER_URL,
  LIST_TTL_MS,
  MATCH_TTL_MS,
  USER_AGENT,
  espnMatchId,
  parseMatchId,
  isEspnMatchId,
  extractHeaderMatches,
  sortMatches,
  combineMatchList,
  demoListItem,
  normalizePlayByPlay,
  normalizeSnapshot,
  normalizeScorecard,
  squadsFromSummary,
  createLiveFeed,
};
