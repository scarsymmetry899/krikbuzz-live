import { useEffect, useMemo, useRef, useState } from "react";
import { api, clearSession, getStoredUser, getToken, saveSession } from "./api.js";
import {
  ballSentence,
  ballsInCurrentOver,
  bowlerSpell,
  chaseEquation,
  currentPartnership,
  groupOvers,
  isTeamWicket,
  phaseName,
  runsInOver,
} from "./matchMath.js";
import PitchStrip from "./PitchStrip.jsx";
import Term from "./Term.jsx";
import AdminPitchMap from "./PitchMap.jsx";
import { BallToken, BrandMark, classifyBall, CricketBat, MicIcon, MomentArt, PhaseOval } from "./shapes.jsx";
import { cueKind, cuesAvailable, playCue } from "./audioCues.js";
import { pitchNote, tagsByIndex } from "./pitchMap.js";
import { createSpeaker, recognitionAvailable, speechAvailable } from "./speech.js";
import { catchupCopy, formatBallLabel, phaseChangeNote } from "./overLabel.js";

function shortName(name) {
  if (!name) return "";
  if (name.endsWith(" Khan") || name === "M Prasidh Krishna") return name;
  if (name === "B Sai Sudharsan") return "Sudharsan";
  return name.split(" ").at(-1);
}

function realPlayerName(...candidates) {
  for (const candidate of candidates) {
    const value = String(candidate || "").trim();
    if (value && !/^(bowler|batter|striker|non-striker)$/i.test(value)) return value;
  }
  return "";
}

function namedBall(ball, match) {
  if (!ball) return null;
  return {
    ...ball,
    striker: realPlayerName(ball.striker, match?.current?.striker, match?.lastBall?.delivery?.striker),
    nonStriker: realPlayerName(ball.nonStriker, match?.current?.nonStriker, match?.lastBall?.delivery?.nonStriker),
    bowler: realPlayerName(ball.bowler, match?.current?.bowler, match?.lastBall?.delivery?.bowler),
  };
}

function momentKind(ball) {
  if (!ball) return null;
  if (ball.runsOffBat === 6 && !ball.wicketType) return "six";
  if (ball.runsOffBat === 4 && !ball.wicketType) return "four";
  if (ball.wicketType === "caught" || ball.wicketType === "caught and bowled") return "caught";
  if (ball.wicketType === "stumped") return "stumped";
  if (ball.wicketType === "lbw") return "lbw";
  if (ball.wicketType === "run out") return "runout";
  if (ball.wicketType === "bowled" || ball.wicketType === "hit wicket") return "bowled";
  return null;
}

function eventLine(ball) {
  if (!ball) return "Waiting for the first ball";
  const bowler = realPlayerName(ball.bowler);
  const striker = realPlayerName(ball.striker);
  const who = bowler && striker ? `${shortName(bowler)} to ${shortName(striker)}` : shortName(bowler || striker);
  const prefix = who ? `${who}: ` : "";
  if (ball.wicketType === "stumped") {
    return (
      <>
        {prefix}
        <Term name="Stumped" />
      </>
    );
  }
  if (ball.wicketType === "lbw") {
    return (
      <>
        {prefix}
        <Term name="LBW" />
      </>
    );
  }
  if (ball.wicketType) return `${prefix}wicket`;
  if (ball.wides) {
    return (
      <>
        {prefix}
        <Term name="Wide" />
      </>
    );
  }
  if (ball.noballs) {
    return (
      <>
        {prefix}
        <Term name="No-ball" />
      </>
    );
  }
  if (ball.legbyes) {
    return (
      <>
        {prefix}
        <Term name="Leg bye" />
      </>
    );
  }
  if (ball.runsOffBat === 4) return `${prefix}four`;
  if (ball.runsOffBat === 6) return `${prefix}six`;
  if (ball.runsOffBat === 0) return `${prefix}no run`;
  return `${prefix}${ball.runsOffBat} run${ball.runsOffBat === 1 ? "" : "s"}`;
}

function connectionLabel(connection) {
  if (connection === "reconnecting" || connection === "error") return "Reconnecting";
  if (connection === "catching-up" || connection === "connecting") return "Catching up";
  return "Following";
}

function readMatchParam() {
  const value = new URLSearchParams(window.location.search).get("match");
  return value && value.trim() ? value.trim() : "";
}

function writeMatchParam(matchId) {
  const url = new URL(window.location.href);
  if (!matchId || matchId === "demo") url.searchParams.delete("match");
  else url.searchParams.set("match", matchId);
  window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
}

function matchApi(matchId, suffix = "") {
  return `/api/matches/${encodeURIComponent(matchId)}${suffix}`;
}

function pickDefaultMatch(matches) {
  const liveIntl = matches.find((row) => row.status === "in" && row.international && !row.replay);
  if (liveIntl) return liveIntl.id;
  const indSl = matches.find((row) => /IND v SL/i.test(row.shortName || row.name || "") && row.status !== "post");
  if (indSl) return indSl.id;
  const live = matches.find((row) => row.status === "in" && !row.replay);
  if (live) return live.id;
  return matches.find((row) => row.id === "demo")?.id || matches[0]?.id || "demo";
}

function formatStartTime(value) {
  if (!value) return "Start time to be confirmed";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
}

function MatchSelector({ matches, matchId, onSelect }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const demo = matches.find((row) => row.replay || row.id === "demo");
  const strip = [
    ...(demo ? [demo] : []),
    ...matches.filter((row) => !row.replay && row.id !== "demo" && (row.status === "in" || row.status === "pre")).slice(0, 11),
  ];
  const filtered = matches.filter((row) => {
    const blob = `${row.shortName || ""} ${row.name || ""} ${row.leagueName || ""} ${row.label || ""}`.toLowerCase();
    return blob.includes(query.trim().toLowerCase());
  });
  return (
    <div className="match-selector">
      <div className="match-selector-strip" role="tablist" aria-label="Live and upcoming matches">
        {strip.map((row) => (
          <button
            key={row.id}
            type="button"
            role="tab"
            aria-selected={row.id === matchId}
            className={`match-pill${row.id === matchId ? " is-active" : ""}`}
            onClick={() => onSelect(row.id)}
          >
            {row.replay ? <span className="match-pill-badge is-demo">Demo Replay</span> : null}
            {row.status === "in" && !row.replay ? <span className="match-pill-live" aria-label="Live" /> : null}
            {row.status === "pre" ? <span className="match-pill-badge is-soon">Soon</span> : null}
            {row.replay ? null : <span className="match-pill-name">{row.shortName || row.name || row.label}</span>}
          </button>
        ))}
        <button type="button" className="match-pill match-pill-all" onClick={() => setOpen(true)}>
          All {matches.length}+ Matches
        </button>
      </div>
      {open ? (
        <div className="match-drawer-backdrop" role="dialog" aria-modal="true" aria-label="All matches" onClick={(event) => event.target === event.currentTarget && setOpen(false)}>
          <div className="match-drawer">
            <div className="match-drawer-head">
              <strong>Pick a match</strong>
              <button type="button" className="sheet-close" onClick={() => setOpen(false)}>
                Close
              </button>
            </div>
            <input
              className="match-drawer-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search IND, SL, SA, ENG…"
              aria-label="Search matches"
            />
            <div className="match-drawer-list">
              {filtered.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  className={`match-drawer-row${row.id === matchId ? " is-active" : ""}`}
                  onClick={() => {
                    onSelect(row.id);
                    setOpen(false);
                  }}
                >
                  <span>
                    {row.status === "in" && !row.replay ? <span className="match-pill-live" /> : null}
                    {row.shortName || row.name || row.label}
                  </span>
                  <span className="match-drawer-meta">
                    {row.replay ? "Demo Replay" : row.status === "in" ? "Live" : row.status === "pre" ? "Upcoming" : "Result"}
                    {row.leagueName ? ` · ${row.leagueName}` : ""}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function AuthScreen({ onAuthed }) {
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const path = mode === "login" ? "/api/auth/login" : "/api/auth/signup";
      const body = mode === "login" ? { email, password } : { email, password, name };
      const result = await api(path, { method: "POST", body: JSON.stringify(body) });
      saveSession(result.token, result.user);
      onAuthed(result.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="topbar-left">
            <span className="brand">
              <BrandMark />
              <span>Krikbuzz Live</span>
            </span>
            <span className="brand-sub">Replay · IPL 2026 final</span>
          </div>
        </div>
      </header>
      <main className="login-shell mown-turf">
        <form className="login-card" onSubmit={submit}>
          <div className="login-kicker">Replay · IPL 2026 final</div>
          <h1 className="login-title">Every ball, linked to player history.</h1>
          <p className="login-sub">Sign in to follow the ball-by-ball pitch replay.</p>
          <div className="mode-switch" role="tablist" aria-label="Account">
            <button type="button" className="speed-btn" role="tab" aria-selected={mode === "login"} onClick={() => setMode("login")}>
              Log in
            </button>
            <button type="button" className="speed-btn" role="tab" aria-selected={mode === "signup"} onClick={() => setMode("signup")}>
              Sign up
            </button>
          </div>
          {mode === "signup" ? (
            <div className="login-field">
              <label htmlFor="signup-name">Name</label>
              <input id="signup-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
            </div>
          ) : null}
          <div className="login-field">
            <label htmlFor="login-email">Email</label>
            <input id="login-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </div>
          <div className="login-field">
            <label htmlFor="login-password">Password</label>
            <input
              id="login-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              minLength={8}
              required
            />
          </div>
          {error ? (
            <p className="error" role="alert">
              {error}
            </p>
          ) : null}
          <button className="login-submit" type="submit" disabled={busy}>
            {busy ? "Please wait" : mode === "login" ? "Log in" : "Sign up"}
          </button>
          <div className="login-credit">Data: Cricsheet (cricsheet.org), ODC-BY 1.0</div>
        </form>
      </main>
    </>
  );
}

function ScorePlates({ runs, wickets }) {
  return (
    <span className="plates-group" aria-label={`${runs} for ${wickets}`}>
      {String(runs)
        .split("")
        .map((digit, index) => (
          <span className="score-plate" key={`${index}-${digit}`}>
            {digit}
          </span>
        ))}
      <span className="plate-slash">/</span>
      <span className="score-plate is-wicket-plate">{wickets}</span>
    </span>
  );
}

function bowlerEconomy(bowler) {
  const [overs, balls] = String(bowler.overs || "0.0").split(".").map(Number);
  const legal = (overs || 0) * 6 + (balls || 0);
  if (!legal) return "–";
  return ((Number(bowler.runs || 0) * 6) / legal).toFixed(2);
}

function Scorecard({ innings, striker, title, anchor }) {
  if (!innings) return <p>Waiting for the first ball</p>;
  const extras = innings.extras || {};
  return (
    <section className="desktop-scorecard phone-scorecard" id={anchor || undefined}>
      <h2 className="sc-title">
        {title || innings.battingTeam}{" "}
        <span>
          {innings.runs}/{innings.wickets} ({innings.overs})
        </span>
      </h2>
      <table className="sc-table">
        <thead>
          <tr>
            <th>Batter</th>
            <th></th>
            <th>R</th>
            <th>B</th>
            <th>4s</th>
            <th>6s</th>
          </tr>
        </thead>
        <tbody>
          {innings.batting.map((batter) => (
            <tr key={batter.name}>
              <td className="sc-name">
                {shortName(batter.name)}
                {!batter.out && batter.name === striker ? " *" : ""}
              </td>
              <td className="sc-how">{batter.out ? batter.dismissal : "not out"}</td>
              <td>{batter.runs}</td>
              <td>{batter.balls}</td>
              <td>{batter.fours}</td>
              <td>{batter.sixes}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="sc-extras">
        <Term name="Extras" /> {extras.total ?? 0} (w {extras.wides ?? 0}, nb {extras.noballs ?? 0}, b {extras.byes ?? 0}, lb {extras.legbyes ?? 0}
        {extras.legbyes ? (
          <>
            {" "}
            · <Term name="Leg bye" />
          </>
        ) : null}
        )
      </p>
      <table className="sc-table">
        <thead>
          <tr>
            <th>Bowler</th>
            <th>
              <Term name="Economy" />
            </th>
            <th>O</th>
            <th>M</th>
            <th>R</th>
            <th>W</th>
          </tr>
        </thead>
        <tbody>
          {innings.bowling.map((bowler) => (
            <tr key={bowler.name}>
              <td className="sc-name">{shortName(bowler.name)}</td>
              <td className="sc-how">{bowlerEconomy(bowler)}</td>
              <td>{bowler.overs}</td>
              <td>{bowler.maidens}</td>
              <td>{bowler.runs}</td>
              <td>{bowler.wickets}</td>
            </tr>
          ))}
          </tbody>
        </table>
    </section>
  );
}

function MatchCentre({ user, onLogout }) {
  const [matches, setMatches] = useState([]);
  const [matchId, setMatchId] = useState(() => readMatchParam());
  const [match, setMatch] = useState(null);
  const [liveHistory, setLiveHistory] = useState(null);
  const [feed, setFeed] = useState([]);
  const [insights, setInsights] = useState(null);
  const [insightsBusy, setInsightsBusy] = useState(false);
  const [loadState, setLoadState] = useState("loading");
  const [error, setError] = useState("");
  const [connection, setConnection] = useState("connecting");
  const [missedBalls, setMissedBalls] = useState([]);
  const [catchNote, setCatchNote] = useState("");
  const [moment, setMoment] = useState(null);
  const [phaseNote, setPhaseNote] = useState("");
  const [liveTick, setLiveTick] = useState(0);
  const [chatEvent, setChatEvent] = useState(null);
  const momentTimerRef = useRef(null);
  const phaseRef = useRef(null);
  const targetRunsRef = useRef(156);
  const [panel, setPanel] = useState(null);
  const [commentaryBySeq, setCommentaryBySeq] = useState({});
  const [pitchTags, setPitchTags] = useState({});
  const [recap, setRecap] = useState(null);
  const [adminOpen, setAdminOpen] = useState(false);
  const [listenOn, setListenOn] = useState(false);
  const [speechSpeed, setSpeechSpeed] = useState(1);
  const [speechMuted, setSpeechMuted] = useState(false);
  const [cuesOn, setCuesOn] = useState(false);
  const [speechState, setSpeechState] = useState({ speaking: false, paused: false, available: speechAvailable() });
  const lastSeqRef = useRef(0);
  const insightsReqRef = useRef(0);
  const seenRef = useRef(new Set());
  const loopRef = useRef(1);
  const catchingRef = useRef(false);
  const speakerRef = useRef(null);
  const listenOnRef = useRef(false);
  const cuesOnRef = useRef(false);
  const recapSeqRef = useRef(0);
  if (!speakerRef.current) speakerRef.current = createSpeaker();

  const deliveries = feed.map((ball) => ({ ...namedBall(ball.delivery, match), deliveryIndex: ball.deliveryIndex }));

  async function load(nextMatchId = matchId) {
    setLoadState("loading");
    setError("");
    setFeed([]);
    setCommentaryBySeq({});
    setPitchTags({});
    setRecap(null);
    setCatchNote("");
    setMissedBalls([]);
    setMoment(null);
    setPanel(null);
    seenRef.current = new Set();
    lastSeqRef.current = 0;
    try {
      const listBody = await api("/api/matches");
      const list = listBody.matches || [];
      setMatches(list);
      const selected = nextMatchId && list.some((row) => row.id === nextMatchId) ? nextMatchId : pickDefaultMatch(list);
      if (selected !== matchId) {
        setMatchId(selected);
        return;
      }
      writeMatchParam(selected === "demo" ? "" : selected);
      const snap = await api(matchApi(selected));
      const balls = await api(matchApi(selected, "/balls?since=0"));
      const latestLoop = balls.balls.at(-1)?.loopNumber || snap.loopNumber || 1;
      const loopBalls = selected === "demo" ? balls.balls.filter((ball) => ball.loopNumber === latestLoop) : balls.balls;
      setMatch(snap);
      if (selected !== "demo") {
        try {
          const h2h = await api(matchApi(selected, "/h2h"));
          setLiveHistory(h2h.history || null);
        } catch {
          setLiveHistory(null);
        }
      } else {
        setLiveHistory(null);
      }
      targetRunsRef.current = snap.targetRuns || 156;
      setFeed(loopBalls);
      const notes = {};
      for (const ball of loopBalls) {
        if (ball.commentary?.text) notes[ball.seq] = ball.commentary.text;
      }
      setCommentaryBySeq(notes);
      try {
        const tagged = await api(matchApi(selected, "/pitch-tags"));
        setPitchTags(tagsByIndex(tagged.tags));
      } catch {
        setPitchTags({});
      }
      seenRef.current = new Set(balls.balls.map((ball) => ball.seq));
      lastSeqRef.current = snap.lastSeq || 0;
      loopRef.current = latestLoop;
      setConnection("live");
      setLoadState(loopBalls.length || snap.status === "scheduled" ? "ready" : "empty");
    } catch (err) {
      setError(err.message);
      setLoadState("error");
    }
  }

  useEffect(() => {
    load(matchId);
    // Reload whenever the selected match changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchId]);

  async function loadInsights(refresh = false, requestedId = matchId) {
    if (!requestedId) return;
    const req = ++insightsReqRef.current;
    setInsightsBusy(true);
    try {
      const suffix = refresh ? "/ai-insights?refresh=1" : "/ai-insights";
      const body = await api(matchApi(requestedId, suffix));
      if (insightsReqRef.current !== req) return;
      setInsights(body);
    } catch {
      // Keep the current card if a refresh of the same match fails.
    } finally {
      if (insightsReqRef.current === req) setInsightsBusy(false);
    }
  }

  useEffect(() => {
    insightsReqRef.current += 1;
    setInsights(null);
    setInsightsBusy(Boolean(matchId));
    if (!matchId) return undefined;
    loadInsights(false, matchId);
    const timer = setInterval(() => loadInsights(false, matchId), 45_000);
    return () => clearInterval(timer);
    // Fetch pulse when the match changes, the user hits Refresh, or the 45s timer fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchId]);

  function selectMatch(nextId) {
    if (!nextId || nextId === matchId) return;
    setMatchId(nextId);
    writeMatchParam(nextId);
  }

  useEffect(() => {
    if (!moment) return undefined;
    clearTimeout(momentTimerRef.current);
    momentTimerRef.current = setTimeout(() => setMoment(null), 4500);
    function onKey(event) {
      if (event.key === "Escape") setMoment(null);
    }
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(momentTimerRef.current);
      window.removeEventListener("keydown", onKey);
    };
  }, [moment]);

  useEffect(() => {
    listenOnRef.current = listenOn;
  }, [listenOn]);

  useEffect(() => {
    cuesOnRef.current = cuesOn;
  }, [cuesOn]);

  useEffect(() => {
    const speaker = speakerRef.current;
    speaker.setListener(setSpeechState);
    return () => speaker.stop();
  }, []);

  useEffect(() => {
    speakerRef.current.setRate(speechSpeed);
  }, [speechSpeed]);

  useEffect(() => {
    speakerRef.current.setMuted(speechMuted);
  }, [speechMuted]);

  useEffect(() => {
    if (!matchId || loadState === "loading" || loadState === "error") return undefined;
    let closed = false;
    let socket;
    let retry;

    let lastBallAt = Date.now();
    let pollTimer;
    let pollHealthy = false;
    let wsDisabled = false;
    let wsFailures = 0;
    let socketOpenedAt = 0;

    function applyPitchTag(deliveryIndex, tag) {
      setPitchTags((prev) => {
        const next = { ...prev };
        if (tag) next[deliveryIndex] = tag;
        else delete next[deliveryIndex];
        return next;
      });
    }

    function applyBall(ball) {
      if (seenRef.current.has(ball.seq)) return;
      seenRef.current.add(ball.seq);
      lastSeqRef.current = Math.max(lastSeqRef.current, ball.seq);
      lastBallAt = Date.now();
      if (ball.loopNumber !== loopRef.current) {
        loopRef.current = ball.loopNumber;
        setFeed([ball]);
      } else {
        setFeed((prev) => [...prev, ball]);
      }
      if (ball.commentary?.text) {
        setCommentaryBySeq((prev) => ({ ...prev, [ball.seq]: ball.commentary.text }));
      }
      if (ball.pitchTag) applyPitchTag(ball.deliveryIndex, ball.pitchTag);
      setMatch((prev) =>
        prev
          ? {
              ...prev,
              lastSeq: ball.seq,
              loopNumber: ball.loopNumber,
              score: ball.score,
              innings: ball.innings,
              currentInnings: ball.currentInnings,
              lastBall: ball,
              targetRuns: prev.targetRuns,
            }
          : prev
      );
      setLoadState("ready");
      const previousPhase = phaseRef.current;
      const nextPhase = {
        loopNumber: ball.loopNumber,
        innings: ball.delivery.innings,
        battingTeam: ball.delivery.battingTeam,
      };
      const note = phaseChangeNote(previousPhase, nextPhase);
      phaseRef.current = nextPhase;
      if (note && !catchingRef.current) {
        setPhaseNote(note);
        setTimeout(() => setPhaseNote((current) => (current === note ? "" : current)), 6000);
      }
      if (!catchingRef.current) {
        const kind = momentKind(ball.delivery);
        if (kind) {
          setMoment({
            kind,
            seq: ball.seq,
            delivery: ball.delivery,
            score: ball.score,
            chase: chaseEquation(ball.score, targetRunsRef.current, ball.currentInnings),
          });
        }
        if (cuesOnRef.current) playCue(cueKind(ball.delivery));
      }
    }

    function markFollowing() {
      catchingRef.current = false;
      setConnection("live");
    }

    function connect() {
      if (closed || wsDisabled) return;
      const reconnecting = Boolean(lastSeqRef.current) && !pollHealthy;
      recapSeqRef.current = lastSeqRef.current;
      if (!pollHealthy) setConnection(reconnecting ? "reconnecting" : "connecting");
      catchingRef.current = !pollHealthy;
      setMissedBalls([]);
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      socketOpenedAt = 0;
      socket = new WebSocket(`${protocol}://${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${lastSeqRef.current}`);
      socket.addEventListener("open", () => {
        socketOpenedAt = Date.now();
        wsFailures = 0;
        if (!pollHealthy) setConnection("catching-up");
      });
      socket.addEventListener("message", (event) => {
        const msg = JSON.parse(event.data);
        if (msg.type === "ball") {
          if (catchingRef.current && !seenRef.current.has(msg.seq)) {
            setMissedBalls((prev) => [...prev, { ...msg.delivery, deliveryIndex: msg.deliveryIndex, loopNumber: msg.loopNumber }]);
          }
          applyBall(msg);
        }
        if (msg.type === "commentary") {
          setCommentaryBySeq((prev) => ({ ...prev, [msg.seq]: msg.text }));
          if (!catchingRef.current && listenOnRef.current) {
            speakerRef.current.enqueueLatest(msg.text);
          }
        }
        if (msg.type === "prediction_settled" || msg.type === "chat") {
          setLiveTick((value) => value + 1);
          if (msg.type === "chat") setChatEvent(msg.message);
        }
        if (msg.type === "pitch_tag") {
          applyPitchTag(msg.deliveryIndex, msg.tag);
        }
        if (msg.type === "caught_up") {
          catchingRef.current = false;
          setConnection("live");
          setMissedBalls((prev) => {
            if (prev.length && recapSeqRef.current > 0) {
              const missed = prev;
              setCatchNote(catchupCopy(missed).summary);
              api(matchApi(matchId, `/recap?since=${recapSeqRef.current}`))
                .then((body) => setRecap({ text: body.text, balls: missed }))
                .catch(() => setRecap({ text: catchupCopy(missed).summary, balls: missed }));
            }
            return [];
          });
        }
      });
      socket.addEventListener("close", () => {
        if (closed || wsDisabled) return;
        const opened = socketOpenedAt > 0;
        const immediate = !opened || Date.now() - socketOpenedAt < 1500;
        if (!opened || immediate) wsFailures += 1;
        else wsFailures = 0;
        if (!opened && pollHealthy && wsFailures >= 2) {
          wsDisabled = true;
          markFollowing();
          return;
        }
        if (!pollHealthy) setConnection("reconnecting");
        const delay = opened ? 1000 : Math.min(8000, 1000 * 2 ** Math.max(0, wsFailures - 1));
        retry = setTimeout(connect, delay);
      });
      socket.addEventListener("error", () => {
        if (!pollHealthy) setConnection("reconnecting");
      });
    }

    async function pollBalls() {
      if (closed) return;
      const socketOpen = socket && socket.readyState === WebSocket.OPEN;
      const recentlyLive = Date.now() - lastBallAt < 4000;
      if (socketOpen && recentlyLive) return;
      try {
        const body = await api(matchApi(matchId, `/balls?since=${lastSeqRef.current}`));
        if (closed) return;
        pollHealthy = true;
        const incoming = body.balls || [];
        if (incoming.length) {
          for (const ball of incoming) applyBall(ball);
          setLiveTick((value) => value + 1);
        }
        if (matchId !== "demo") {
          try {
            const snap = await api(matchApi(matchId));
            if (!closed) {
              setMatch(snap);
              targetRunsRef.current = snap.targetRuns || targetRunsRef.current;
            }
          } catch {
            // Keep the last snapshot if a refresh fails.
          }
        }
        if (!socket || socket.readyState !== WebSocket.OPEN) markFollowing();
      } catch {
        pollHealthy = false;
        if (!socket || socket.readyState !== WebSocket.OPEN) setConnection("reconnecting");
      }
    }

    async function startFeed() {
      try {
        const health = await fetch("/api/health");
        if (health.headers.get("x-krikbuzz-websocket") === "0" || matchId !== "demo") {
          wsDisabled = true;
        }
      } catch {
        // Fall through to the normal WebSocket attempt.
      }
      if (closed) return;
      if (wsDisabled) {
        markFollowing();
        pollBalls();
      } else {
        connect();
      }
      pollTimer = setInterval(pollBalls, 2800);
    }

    startFeed();
    return () => {
      closed = true;
      clearTimeout(retry);
      clearInterval(pollTimer);
      if (socket) socket.close();
    };
  }, [loadState, matchId]);

  const lastRecord = feed[feed.length - 1] || null;
  const last = namedBall(lastRecord?.delivery || null, match);
  const overBalls = ballsInCurrentOver(deliveries);
  const partnership = currentPartnership(deliveries);
  const spell = bowlerSpell(deliveries, last?.bowler);
  const overs = groupOvers(deliveries);
  const chase = match ? chaseEquation(match.score, match.targetRuns, match.currentInnings, match.maxOvers) : null;
  const history = liveHistory || match?.lastBall?.history || lastRecord?.history || null;
  const phase = last ? phaseName(last.overNo, match?.maxOvers) : match?.status === "scheduled" ? "Upcoming" : "Powerplay";
  const covered = connection === "reconnecting" || connection === "error";
  const catchingUp = (connection === "catching-up" || connection === "connecting") && missedBalls.length > 0;
  const pitchBalls = catchingUp ? missedBalls : overBalls;
  const catchCopy = catchingUp ? catchupCopy(missedBalls) : null;
  const previousOverKeys = useMemo(() => {
    const keys = new Set();
    if (!catchingUp || !missedBalls.length) return keys;
    const latest = missedBalls[missedBalls.length - 1];
    for (const ball of missedBalls) {
      if (ball.overNo !== latest.overNo || ball.innings !== latest.innings) keys.add(`${ball.innings}-${ball.overNo}`);
    }
    return keys;
  }, [catchingUp, missedBalls]);

  const commentaryText = (
    (lastRecord && commentaryBySeq[lastRecord.seq]) ||
    (last
      ? ballSentence(last).replace(`${last.striker} to ${last.bowler}`, `${last.bowler} to ${last.striker}`)
      : "Waiting for the first ball")
  )
    .replace(/<[^>]+>/g, " ")
    .replace(/\bBowler to Batter\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const lastPitchTag = lastRecord ? pitchTags[lastRecord.deliveryIndex] : null;
  const lastPitchNote = last ? pitchNote(lastPitchTag) : "";

  const currentInnings = match?.innings?.find((innings) => innings.innings === match.currentInnings) || match?.innings?.[0];
  const firstInnings = match?.innings?.find((innings) => innings.innings === 1);
  const latestInfo = classifyBall(last);
  const pace =
    chase && match?.score?.runRate != null && chase.requiredRate != null
      ? Number(match.score.runRate) - Number(chase.requiredRate)
      : null;

  if (loadState === "loading") {
    return (
      <>
        <MatchSelector matches={matches} matchId={matchId || "demo"} onSelect={selectMatch} />
        <main className="match-shell">
          <p role="status">Loading the match</p>
        </main>
      </>
    );
  }

  if (loadState === "error") {
    return (
      <>
        <MatchSelector matches={matches} matchId={matchId || "demo"} onSelect={selectMatch} />
        <main className="match-shell">
          <p className="error" role="alert">
            Could not load the match. {error}
          </p>
          <button type="button" className="login-submit" onClick={() => load(matchId)}>
            Try again
          </button>
        </main>
      </>
    );
  }

  const pitch = (
    <PitchStrip
      balls={pitchBalls}
      bowler={realPlayerName(last?.bowler, match?.current?.bowler)}
      striker={realPlayerName(last?.striker, match?.current?.striker)}
      covered={covered}
      catchingUp={catchingUp}
      caption={catchCopy ? catchCopy.caption : lastPitchNote || "Balls in order, not where they pitched"}
      previousOverKeys={previousOverKeys}
      overRuns={runsInOver(overBalls)}
      tagsByIndex={pitchTags}
    />
  );

  const commentary = (
    <section className={`commentary-hero${latestInfo.isWicket ? " is-wicket" : ""}${latestInfo.isBoundary ? " is-boundary" : ""}`} aria-label="Ball commentary">
      <div className="commentary-hero-top">
        <div className="commentary-badge">
          <BallToken kind={latestInfo.kind} />
        </div>
        <div className="commentary-event-wrap">
          <h1 className="commentary-event-line">
            <span className="commentary-over-tag">{formatBallLabel(last)}</span>
            {eventLine(last)}
          </h1>
        </div>
      </div>
      <p className={`commentary-body${/before today|before this match/i.test(commentaryText) ? "" : ""}`}>
        {/before today|before this match/i.test(commentaryText) ? <span className="hist-hi">{commentaryText}</span> : commentaryText}
      </p>
      {lastPitchNote ? <p className="pitch-note">{lastPitchNote}</p> : null}
    </section>
  );

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="topbar-left">
            <span className="brand">
              <BrandMark />
              <span>Krikbuzz Live</span>
            </span>
            <span className="brand-sub">{match?.replay ? "Replay · IPL 2026 final" : match?.shortName || match?.label || "Live cricket"}</span>
          </div>
          <div className="topbar-right">
            <span className={`conn-pill${connection === "reconnecting" || connection === "error" ? " is-reconnecting" : ""}`} role="status">
              <span className="conn-dot" />
              {connectionLabel(connection)}
            </span>
            {user?.role === "admin" && matchId === "demo" ? (
              <button className="topbar-btn" type="button" onClick={() => setAdminOpen(true)}>
                Pitch map
              </button>
            ) : null}
            <button className="topbar-btn" type="button" onClick={onLogout}>
              Log out
            </button>
          </div>
        </div>
      </header>
      <MatchSelector matches={matches} matchId={matchId} onSelect={selectMatch} />

      {match?.status === "scheduled" ? (
        <section className="prematch-centre">
          <p className="prematch-kicker">Upcoming</p>
          <h1 className="prematch-title">{(match.teams || []).join(" v ") || match.label}</h1>
          <p className="prematch-meta">
            {match.venue || "Venue TBC"} · {formatStartTime(match.startDate)}
          </p>
          <p className="prematch-note">{match.preMatchNote || match.summary || "The first ball has not been bowled yet."}</p>
          <div className="prematch-squads">
            {(match.squads || []).map((squad) => (
              <div key={squad.team} className="prematch-squad">
                <h2>{squad.team}</h2>
                <ul>
                  {(squad.players || []).map((player) => (
                    <li key={player.id || player.name}>
                      {player.name}
                      {player.captain ? " (c)" : ""}
                      {player.keeper ? " (wk)" : ""}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {match?.status === "scheduled" ? (
        <AiMatchPulse insights={insights} busy={insightsBusy} onRefresh={() => loadInsights(true)} speaker={speakerRef.current} />
      ) : null}

      <div className={`match-shell${match?.status === "scheduled" ? " is-prematch" : ""}`} id="main">
        {match?.status === "scheduled" ? (
          <div className="col-right">
            <FeatureDock panel={panel} setPanel={setPanel} />
          </div>
        ) : (
        <>
        <div className="col-left">
          <section className="turf-hero mown-turf">
            <div className="score-row">
              <div>
                <div className="team-name">{match?.score?.battingTeam || "Waiting for the first ball"}</div>
                <div className="plates-line">
                  <ScorePlates runs={match?.score?.runs ?? 0} wickets={match?.score?.wickets ?? 0} />
                  <span className="overs-readout">
                    Overs <strong>{match?.score?.overs || "0.0"}</strong>
                  </span>
                </div>
              </div>
              <div className="phase-box">
                <PhaseOval phase={phase} />
                <span className="phase-lbl">
                  <Term name={phase} />
                </span>
              </div>
            </div>
            {chase && match?.maxOvers ? (
              <div className="chase-strip">
                <div className="chase-top">
                  <div className="chase-main">
                    <Term name="The chase" /> Need {chase.runsNeeded} off {chase.ballsLeft}
                  </div>
                  <span className="pace-delta-pill">
                    <Term name="Run rate" /> {Number(match.score.runRate || 0).toFixed(2)}{" "}
                    <span className={pace >= 0 ? "delta-pos" : "delta-neg"}>
                      {pace >= 0 ? "+" : ""}
                      {pace?.toFixed(2)}
                    </span>{" "}
                    vs <Term name="Required rate" /> {chase.requiredRate == null ? "–" : Number(chase.requiredRate).toFixed(2)}
                  </span>
                </div>
                <div className="chase-track-row">
                  <div className="chase-track" aria-label={`${match.score.runs} of ${chase.target}`}>
                    <div className="chase-track-fill" style={{ width: `${Math.min(100, (match.score.runs / chase.target) * 100)}%` }} />
                  </div>
                  <span>
                    {match.score.runs}/{chase.target}
                  </span>
                </div>
              </div>
            ) : (
              <div className="chase-strip">
                <div className="chase-main">
                  {match?.summary || (
                    <>
                      <Term name="Run rate" /> {Number(match?.score?.runRate ?? 0).toFixed(2)}
                    </>
                  )}
                </div>
              </div>
            )}
            {pitch}
          </section>

          <CreaseAndSpell partnership={partnership} spell={spell} striker={last?.striker} currentBowler={match?.current?.bowler} />
          <Scorecard innings={currentInnings} striker={last?.striker} anchor="scorecard" />
        </div>

        <div className="col-spine mown-turf">{pitch}</div>

        <div className="col-right">
          {phaseNote ? (
            <div className="phase-note" role="status">
              {phaseNote}
            </div>
          ) : null}
          {catchCopy || recap ? (
            <div className="catchup-banner">
              <div>
                <span className="catchup-banner-tag">While you were away</span>
                {recap?.text || catchCopy.summary}
                {recap?.balls?.length ? (
                  <ol className="catchup-balls">
                    {recap.balls.map((ball, index) => (
                      <li key={`${ball.overNo}-${ball.deliveryInOver}-${index}`}>{eventLine(ball)}</li>
                    ))}
                  </ol>
                ) : null}
                {recap?.text ? (
                  <button
                    className="catchup-listen"
                    type="button"
                    onClick={() => speakerRef.current.speak(recap.text, { replace: true })}
                  >
                    Listen to recap
                  </button>
                ) : null}
                <button className="catchup-dismiss" type="button" onClick={() => { setRecap(null); setCatchNote(""); setMissedBalls([]); }}>
                  Dismiss
                </button>
              </div>
            </div>
          ) : null}
          {commentary}
          <AiMatchPulse insights={insights} busy={insightsBusy} onRefresh={() => loadInsights(true)} speaker={speakerRef.current} />
          <FeatureDock panel={panel} setPanel={setPanel} />
          <Momentum
            overs={overs}
            currentInnings={last?.innings || match?.currentInnings || 1}
            currentOverNo={last ? last.overNo : 0}
            currentRuns={runsInOver(overBalls)}
          />
          <div className="desktop-lower-grid">
            <HeadToHead history={history} />
            <RecentOvers overs={overs} />
          </div>
          {firstInnings && match?.currentInnings === 2 ? <Scorecard innings={firstInnings} title={`First innings · ${firstInnings.battingTeam}`} /> : null}
          <footer className="page-footer">
            <a className="scorecard-hint" href="#scorecard">
              Full scorecard below
            </a>
            <span>{match?.replay ? "Data: Cricsheet (cricsheet.org), ODC-BY 1.0" : "Live scores from ESPN public cricket feeds"}</span>
          </footer>
        </div>
        </>
        )}
      </div>

      <MobileDock panel={panel} setPanel={setPanel} />
      {panel ? (
        <FeatureSheet
          panel={panel}
          setPanel={setPanel}
          commentaryText={commentaryText}
          eventText={eventLine(last)}
          overs={formatBallLabel(last)}
          recapText={recap?.text || ""}
          listenOn={listenOn}
          setListenOn={setListenOn}
          speechSpeed={speechSpeed}
          setSpeechSpeed={setSpeechSpeed}
          speechMuted={speechMuted}
          setSpeechMuted={setSpeechMuted}
          cuesOn={cuesOn}
          setCuesOn={setCuesOn}
          speechState={speechState}
          speaker={speakerRef.current}
          liveTick={liveTick}
          chatEvent={chatEvent}
          matchId={matchId}
          replay={Boolean(match?.replay)}
        />
      ) : null}
      {adminOpen ? (
        <AdminPitchMap
          feed={feed}
          tagsByIndex={pitchTags}
          onClose={() => setAdminOpen(false)}
          onSaved={(tag, clearedIndex) => {
            setPitchTags((prev) => {
              const next = { ...prev };
              if (tag) next[tag.deliveryIndex] = tag;
              else if (clearedIndex != null) delete next[clearedIndex];
              return next;
            });
          }}
        />
      ) : null}
      {moment ? (
        <MomentOverlay
          moment={moment}
          commentary={commentaryBySeq[moment.seq] || ballSentence(moment.delivery).replace(`${moment.delivery.striker} to ${moment.delivery.bowler}`, `${moment.delivery.bowler} to ${moment.delivery.striker}`)}
          eventText={eventLine(moment.delivery)}
          score={moment.score}
          chase={moment.chase}
          ballLabel={formatBallLabel(moment.delivery)}
          onClose={() => setMoment(null)}
        />
      ) : null}
    </>
  );
}

function CreaseAndSpell({ partnership, spell, striker, currentBowler }) {
  const max = Math.max(1, ...(partnership?.batters.map((batter) => batter.runs) || [1]));
  const spellRuns = spell.slots.reduce((sum, slot) => sum + (slot?.runs || 0), 0);
  const spellWkts = spell.slots.reduce((sum, slot) => sum + (slot?.wickets || 0), 0);
  return (
    <section className="section-block">
      <div className="section-head">
        <h2 className="section-title">
          <Term name="At the crease" />
        </h2>
        <span className="section-meta">
          {partnership ? (
            <>
              <Term name="Partnership" /> {partnership.runs} from {partnership.balls}
            </>
          ) : (
            ""
          )}
        </span>
      </div>
      <div className="crease-grid">
        <div>
          <div className="partnership-bats">
            {(partnership?.batters || []).map((batter) => (
              <div className="bat-row" key={batter.name}>
                <span className={`bat-batter${batter.name === striker ? " is-striker" : ""}`}>{shortName(batter.name)}</span>
                <span className="bat-track">
                  <CricketBat ratio={batter.runs / max} striker={batter.name === striker} />
                  <span className="bat-part-num">{batter.runs}</span>
                </span>
                <span className="bat-score">
                  <span className="bat-runs">{batter.runs}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
        <div>
          <div className="spell-bowler-line">
            <span className="spell-bowler-name">{realPlayerName(spell.bowler, currentBowler) || "—"}</span>
            <span className="spell-fig">
              {spellRuns}/{spellWkts}
            </span>
          </div>
          <div className="spell-slots">
            {spell.slots.map((slot, index) => (
              <div className={`spell-slot${slot ? "" : " is-empty"}${index === spell.slots.filter(Boolean).length - 1 ? " is-current" : ""}`} key={index}>
                <div className="spell-slot-ov">{slot ? `Ov ${slot.overNo + 1}` : "—"}</div>
                <div className="spell-slot-val">
                  {slot ? (
                    <>
                      {slot.runs}
                      {slot.wickets ? <span className="wkt-red">/{slot.wickets}</span> : null}
                    </>
                  ) : (
                    "–"
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function Momentum({ overs, currentInnings, currentOverNo, currentRuns }) {
  const maxRuns = Math.max(12, ...overs.map((over) => over.runs), 1);
  const barsRef = useRef(null);
  useEffect(() => {
    const strip = barsRef.current;
    const current = strip?.querySelector(".mom-bar.is-current");
    if (!strip || !current) return;
    const left = current.parentElement.parentElement.offsetLeft;
    strip.scrollLeft = Math.max(0, left - strip.clientWidth / 2 + current.clientWidth / 2);
  }, [currentInnings, currentOverNo, overs.length]);
  return (
    <section className="momentum-strip" aria-label="Innings momentum">
      <div className="momentum-head">
        <span className="momentum-title">Over momentum</span>
        <span className="momentum-sub">
          Runs per over · Latest: Ov {currentOverNo + 1} ({currentRuns} runs)
        </span>
      </div>
      <div className="momentum-bars" ref={barsRef}>
        {overs.map((over) => {
          const pct = Math.max(16, Math.round((over.runs / maxRuns) * 100));
          const current = over.innings === currentInnings && over.overNo === currentOverNo;
          return (
            <div className="mom-col" key={`${over.innings}-${over.overNo}`}>
              <span className="mom-val">{over.runs}</span>
              <div className="mom-bar-wrap">
                <div className={`mom-bar${over.runs >= 12 ? " is-big" : ""}${current ? " is-current" : ""}`} style={{ height: `${pct}%` }}>
                  {over.balls.some((ball) => isTeamWicket(ball)) ? <span className="mom-wkt-dot" aria-label="Wicket" /> : null}
                </div>
              </div>
              <span className="mom-lbl">Ov {over.overNo + 1}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function HeadToHead({ history }) {
  const stat = history?.batterVsBowler;
  if (history?.source === "live") {
    const batter = history.live?.batter;
    const bowler = history.live?.bowler;
    return (
      <section className="section-block">
        <div className="section-head">
          <h2 className="section-title">Head to head</h2>
          <span className="section-meta">This match</span>
        </div>
        <p className="h2h-sentence">
          {realPlayerName(history.striker?.name) || "—"} v {realPlayerName(history.bowler?.name) || "—"}
        </p>
        <div className="h2h-big-strip">
          <div className="h2h-stat">
            <div className="h2h-num">{batter?.runs ?? "–"}</div>
            <div className="h2h-lbl">Batter runs</div>
          </div>
          <div className="h2h-stat">
            <div className="h2h-num">{batter?.balls ?? "–"}</div>
            <div className="h2h-lbl">Balls</div>
          </div>
          <div className="h2h-stat">
            <div className="h2h-num">{bowler?.wickets ?? "–"}</div>
            <div className="h2h-lbl">Bowler wkts</div>
          </div>
          <div className="h2h-stat">
            <div className="h2h-num">{bowler?.economy ?? "–"}</div>
            <div className="h2h-lbl">Economy</div>
          </div>
        </div>
        <p className="h2h-ctx-val">{history.note}</p>
      </section>
    );
  }
  return (
    <section className="section-block">
      <div className="section-head">
        <h2 className="section-title">Head to head</h2>
        <span className="section-meta">Record before today</span>
      </div>
      {history ? (
        <>
          <p className="h2h-sentence">
            {history.striker.name} v {history.bowler.name}
          </p>
          <div className="h2h-big-strip">
            <div className="h2h-stat">
              <div className="h2h-num">{stat?.balls ?? 0}</div>
              <div className="h2h-lbl">Balls</div>
            </div>
            <div className="h2h-stat">
              <div className="h2h-num">{stat?.runs ?? 0}</div>
              <div className="h2h-lbl">Runs</div>
            </div>
            <div className="h2h-stat">
              <div className="h2h-num">{stat?.strikeRate ?? 0}</div>
              <div className="h2h-lbl">
                <Term name="Strike rate" />
              </div>
            </div>
            <div className="h2h-stat">
              <div className="h2h-num">{stat?.bowlerWickets ?? 0}</div>
              <div className="h2h-lbl">Outs</div>
            </div>
          </div>
          <div className="h2h-ctx-row">
            <span className="h2h-ctx-label">At this ground</span>
            <span className="h2h-ctx-val">
              {history.batterAtGround ? `${history.batterAtGround.runs} runs, ${history.batterAtGround.balls} balls` : "No prior balls"}
            </span>
          </div>
        </>
      ) : (
        <p>Waiting for the first ball</p>
      )}
    </section>
  );
}

function RecentOvers({ overs }) {
  return (
    <section className="section-block">
      <div className="section-head">
        <h2 className="section-title">Recent overs</h2>
      </div>
      <div className="recent-overs-list">
        {overs.slice(-6).map((over) => (
          <div className="ro-row" key={`${over.innings}-${over.overNo}`}>
            <div>
              <div className="ro-ov">Over {over.overNo + 1}</div>
              <div className="ro-bowler">{shortName(over.balls[0]?.bowler)}</div>
            </div>
            <div className="ro-balls">
              {over.balls.map((ball, index) => {
                const info = classifyBall(ball);
                return (
                  <span className={`ro-pill${info.isBoundary ? " is-boundary" : ""}${info.isWicket ? " is-wicket" : ""}`} key={index}>
                    {info.chip}
                  </span>
                );
              })}
            </div>
            <div className="ro-runs">
              {over.runs}
              <span>runs</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function FeatureDock({ panel, setPanel }) {
  const tabs = [
    ["mic", "Stump mic", "Listen · play & speed"],
    ["umpire", "Third umpire", "Ask by voice or text"],
    ["predict", "Call the over", "Predict next over"],
    ["stands", "The stands", "Fan chat"],
  ];
  return (
    <nav className="desktop-feature-dock" aria-label="Match tools">
      {tabs.map(([id, title, sub]) => (
        <button key={id} className={`df-btn${panel === id ? " is-active" : ""}`} type="button" onClick={() => setPanel(panel === id ? null : id)}>
          <span>
            <div className="df-title">{title}</div>
            <div className="df-sub">{sub}</div>
          </span>
          {id === "umpire" ? (
            <span className="df-mic-pill" aria-hidden="true">
              <MicIcon size={17} />
            </span>
          ) : null}
        </button>
      ))}
    </nav>
  );
}

function MobileDock({ panel, setPanel }) {
  const tabs = [
    ["mic", "Stump mic", "Listen"],
    ["umpire", "Third umpire", "Ask · mic"],
    ["predict", "Call the over", "Predict"],
    ["stands", "The stands", "Chat"],
  ];
  return (
    <nav className="thumb-dock" aria-label="Match tools">
      {tabs.map(([id, name, sub]) => (
        <button key={id} className={`dock-btn${panel === id ? " is-active" : ""}`} type="button" onClick={() => setPanel(panel === id ? null : id)}>
          <span className="dock-icon" aria-hidden="true">
            {id === "umpire" ? <MicIcon size={19} /> : null}
          </span>
          <span className="dock-name">{name}</span>
          <span className="dock-sub">{sub}</span>
        </button>
      ))}
    </nav>
  );
}

function FeatureSheet({
  panel,
  setPanel,
  commentaryText,
  eventText,
  overs,
  recapText,
  listenOn,
  setListenOn,
  speechSpeed,
  setSpeechSpeed,
  speechMuted,
  setSpeechMuted,
  cuesOn,
  setCuesOn,
  speechState,
  speaker,
  liveTick,
  chatEvent,
  matchId,
  replay,
}) {
  const titles = {
    mic: ["Stump mic", replay ? "Listen to replay commentary" : "Listen to live commentary"],
    umpire: ["Third umpire", "Ask about this match or player history by voice or text"],
    predict: ["Call the over", "Predict runs in the next over · Locks at over start"],
    stands: ["The stands", replay ? "Match chat during the replay" : "Match chat"],
  };
  const [title, sub] = titles[panel];
  const panelRef = useRef(null);
  useEffect(() => {
    const node = panelRef.current;
    const focusable = node?.querySelector("button, input, select");
    focusable?.focus();
    function onKey(event) {
      if (event.key === "Escape") setPanel(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panel, setPanel]);
  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.target === event.currentTarget && setPanel(null)}>
      <div className="sheet-panel" ref={panelRef} tabIndex={-1}>
        <div className="sheet-head">
          <div>
            <h2 className="sheet-title">{title}</h2>
            <div className="sheet-sub">{sub}</div>
          </div>
          <button className="sheet-close" type="button" onClick={() => setPanel(null)}>
            Close
          </button>
        </div>
        {panel === "mic" ? (
          <ListenBody
            text={commentaryText}
            eventText={eventText}
            overs={overs}
            recapText={recapText}
            listenOn={listenOn}
            setListenOn={setListenOn}
            speechSpeed={speechSpeed}
            setSpeechSpeed={setSpeechSpeed}
            speechMuted={speechMuted}
            setSpeechMuted={setSpeechMuted}
            cuesOn={cuesOn}
            setCuesOn={setCuesOn}
            speechState={speechState}
            speaker={speaker}
          />
        ) : null}
        {panel === "umpire" ? <AskBody listenOn={listenOn} speaker={speaker} matchId={matchId} /> : null}
        {panel === "predict" ? <PredictBody liveTick={liveTick} matchId={matchId} /> : null}
        {panel === "stands" ? <ChatBody liveTick={liveTick} chatEvent={chatEvent} matchId={matchId} /> : null}
      </div>
    </div>
  );
}

function ListenBody({
  text,
  eventText,
  overs,
  recapText,
  listenOn,
  setListenOn,
  speechSpeed,
  setSpeechSpeed,
  speechMuted,
  setSpeechMuted,
  cuesOn,
  setCuesOn,
  speechState,
  speaker,
}) {
  const bars = [35, 62, 84, 48, 95, 70, 40, 88, 66, 52, 78, 92, 58, 44, 72, 82, 36, 60, 48, 30];
  const available = speechAvailable();
  const playing = speechState.speaking && !speechState.paused;
  function play() {
    if (!available) return;
    speaker.speak(text || "", { replace: true });
  }
  return (
    <>
      {!available ? <p className="voice-fallback">Spoken commentary is not available in this browser.</p> : null}
      <div className="mic-player-box">
        <div className="mic-now-line">
          {playing ? "Playing" : speechMuted ? "Muted" : "Ready"} · {overs} {eventText}
        </div>
        <div className="mic-controls-row">
          <button
            className="mic-play-btn"
            type="button"
            aria-label={playing ? "Pause audio commentary" : "Play audio commentary"}
            onClick={() => (playing ? speaker.pause() : speechState.paused ? speaker.resume() : play())}
            disabled={!available}
          >
            {playing ? "❚❚" : "▶"}
          </button>
          <div className="mic-wave" aria-hidden="true">
            {bars.map((height, index) => (
              <span key={index} className={playing && index < 12 ? "is-played" : ""} style={{ height: `${height}%` }} />
            ))}
          </div>
        </div>
      </div>
      <div className="speed-row">
        <span>Playback speed</span>
        <div className="speed-pills">
          {[0.9, 1, 1.15, 1.3].map((value) => (
            <button key={value} className={`speed-btn${speechSpeed === value ? " is-active" : ""}`} type="button" onClick={() => setSpeechSpeed(value)}>
              {value}×
            </button>
          ))}
        </div>
      </div>
      <div className="toggle-row">
        <span>Follow every ball aloud</span>
        <button className="toggle-pill" type="button" onClick={() => setListenOn((value) => !value)} disabled={!available}>
          {listenOn ? "On" : "Off"}
        </button>
      </div>
      <div className="toggle-row">
        <span>Mute speech</span>
            <button className="toggle-pill" type="button" onClick={() => setSpeechMuted((value) => !value)}>
          {speechMuted ? "Unmute" : "Mute"}
        </button>
      </div>
      <div className="toggle-row">
        <span>Soft ball cues</span>
        <button className="toggle-pill" type="button" onClick={() => setCuesOn((value) => !value)} disabled={!cuesAvailable()}>
          {cuesOn ? "On" : "Off"}
        </button>
      </div>
      <button
        className="login-submit recap-read-btn"
        type="button"
        disabled={!available || !recapText}
        onClick={() => speaker.speak(recapText, { replace: true })}
      >
        Read recap
      </button>
    </>
  );
}

function bucketLabel(bucket) {
  if (bucket === "0-5") return "0–5";
  if (bucket === "11+") return "11+";
  return "6–10";
}

function AiMatchPulse({ insights, busy, onRefresh, speaker }) {
  const gemini = insights?.source === "gemini";
  const win = insights?.winProbability;
  const pctA = Number(win?.teamA?.pct ?? 50);
  const projection = insights?.nextOverProjection;
  function listen() {
    if (!insights) return;
    const keys = (insights.tacticalKeys || []).join(". ");
    speaker?.speak(`${insights.headline}. ${keys}`, { replace: true });
  }
  return (
    <section className="ai-pulse" aria-label="AI Match Pulse">
      <div className="ai-pulse-head">
        <div className="ai-pulse-title-row">
          <h2 className="ai-pulse-title">AI Match Pulse</h2>
          <span className={`ai-pulse-badge${gemini ? " is-gemini" : ""}`}>{gemini ? "Gemini AI" : "Match Snapshot"}</span>
        </div>
        <div className="ai-pulse-actions">
          <button className="ai-pulse-btn" type="button" onClick={listen} disabled={!insights}>
            Listen
          </button>
          <button className={`ai-pulse-btn${busy ? " is-busy" : ""}`} type="button" onClick={onRefresh} disabled={busy}>
            Refresh
          </button>
        </div>
      </div>
      {busy && !insights ? <p className="ai-pulse-status">Reading the match…</p> : null}
      {insights ? (
        <>
          <p className="ai-pulse-headline">{insights.headline}</p>
          {win ? (
            <div className="ai-win">
              <div className="ai-win-label">AI Win Probability</div>
              <div className="ai-win-bar" role="img" aria-label={`${win.teamA.name} ${win.teamA.pct} percent, ${win.teamB.name} ${win.teamB.pct} percent`}>
                <span className="ai-win-a" style={{ width: `${pctA}%` }} />
              </div>
              <div className="ai-win-teams">
                <span>
                  {win.teamA.name} {win.teamA.pct}%
                </span>
                <span>
                  {win.teamB.name} {win.teamB.pct}%
                </span>
              </div>
              {win.note ? <p className="ai-win-note">{win.note}</p> : null}
            </div>
          ) : null}
          {projection ? (
            <div className="ai-over-call">
              <span className="ai-over-chip">AI Next-Over Call · {bucketLabel(projection.bucket)}</span>
              <span className="ai-over-label">{projection.label}</span>
              <p className="ai-over-rationale">{projection.rationale}</p>
            </div>
          ) : null}
          <ul className="ai-pulse-keys">
            {(insights.tacticalKeys || []).slice(0, 3).map((key) => (
              <li key={key}>{key}</li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

function AskBody({ listenOn, speaker, matchId }) {
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState("");
  const [answer, setAnswer] = useState("");
  const [answerSource, setAnswerSource] = useState("code");
  const [chips, setChips] = useState(["What is the score?", "Who is batting?", "Who won the toss?"]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef(null);
  const voiceOk = recognitionAvailable();

  useEffect(() => {
    api(matchApi(matchId, "/ask"), { method: "POST", body: JSON.stringify({ question: "" }) })
      .then((result) => setChips(result.suggestions || []))
      .catch(() => setChips([]));
  }, [matchId]);

  async function ask(text) {
    const next = String(text || "").trim();
    if (!next) return;
    setQuestion(next);
    setAsked(next);
    setBusy(true);
    setError("");
    try {
      const result = await api(matchApi(matchId, "/ask"), { method: "POST", body: JSON.stringify({ question: next }) });
      setAnswer(result.answer);
      setAnswerSource(result.source || "code");
      if (result.suggestions?.length) setChips(result.suggestions);
      if (listenOn) speaker.speak(result.answer, { replace: true });
    } catch (err) {
      setAnswer("");
      setAnswerSource("code");
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function toggleListen() {
    if (!voiceOk) return;
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new Ctor();
    recognition.lang = "en-IN";
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const spoken = event.results?.[0]?.[0]?.transcript || "";
      setListening(false);
      if (spoken) ask(spoken);
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  }

  return (
    <>
      {busy ? <p role="status">Asking the match…</p> : null}
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      {answer ? (
        <div className="umpire-answer">
          <div className="umpire-q">You asked: “{asked}”</div>
          <p className="umpire-a">{answer}</p>
          <div className="umpire-answer-meta">
            {answerSource === "gemini" ? <span className="ai-pulse-badge is-gemini">Gemini AI</span> : null}
            <button className="ai-pulse-btn" type="button" onClick={() => speaker?.speak(answer, { replace: true })}>
              Listen
            </button>
          </div>
        </div>
      ) : null}
      <div className="umpire-chips">
        {chips.map((chip) => (
          <button key={chip} className="umpire-chip" type="button" onClick={() => ask(chip)}>
            {chip}
          </button>
        ))}
      </div>
      {!voiceOk ? <p className="voice-fallback">Voice input not supported in this browser — type your question below</p> : null}
      {listening ? (
        <p className="listen-indicator" role="status">
          Listening…
        </p>
      ) : null}
      <div className="umpire-input-row">
        {voiceOk ? (
          <button
            className={`umpire-mic-btn${listening ? " is-listening" : ""}`}
            type="button"
            aria-label="Ask Third umpire by voice"
            aria-pressed={listening}
            onClick={toggleListen}
          >
            <MicIcon size={22} />
          </button>
        ) : null}
        <input
          className="umpire-text-input"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(event) => event.key === "Enter" && ask(question)}
          placeholder="Ask a question about the match…"
          aria-label="Ask Third umpire by text"
        />
        <button className="umpire-send-btn" type="button" onClick={() => ask(question)} disabled={busy}>
          Ask
        </button>
      </div>
    </>
  );
}

function PredictBody({ liveTick, matchId }) {
  const [open, setOpen] = useState(null);
  const [picks, setPicks] = useState([]);
  const [board, setBoard] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const current = picks.find((pick) => open && pick.loopNumber === open.loopNumber && pick.innings === open.innings && pick.over === open.over);

  async function refresh() {
    try {
      const mine = await api(matchApi(matchId, "/predictions"));
      const table = await api(matchApi(matchId, "/leaderboard"));
      setOpen(mine.open);
      setPicks(mine.picks || []);
      setBoard(table.leaderboard || []);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    refresh();
  }, [liveTick, matchId]);

  async function choose(bucket) {
    if (!open) return;
    setBusy(true);
    setError("");
    try {
      await api(matchApi(matchId, "/predictions"), {
        method: "POST",
        body: JSON.stringify({ innings: open.innings, over: open.over, bucket }),
      });
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="predict-rules">
        {open ? `Open for innings ${open.innings}, over ${open.over}.` : "No over is open for a prediction."} Locks at over start · <strong>10 points</strong> exact, <strong>3 points</strong> next bucket.
      </p>
      <div className="predict-buckets" role="radiogroup" aria-label="Predicted runs">
        {[
          ["0-5", "0–5", "Tight over"],
          ["6-10", "6–10", "Middle"],
          ["11+", "11+", "Big over"],
        ].map(([bucket, range, label]) => (
          <button
            key={bucket}
            className={`bucket-btn${current?.bucket === bucket ? " is-picked" : ""}`}
            type="button"
            disabled={!open || busy}
            onClick={() => choose(bucket)}
          >
            <span className="bucket-range">{range}</span>
            <span className="bucket-lbl">{current?.bucket === bucket ? "Picked" : label}</span>
          </button>
        ))}
      </div>
      {current ? (
        <p className="predict-rules">
          Your pick: {current.bucket}
          {current.points == null ? " · waiting for the over to finish" : ` · ${current.points} points (${current.result})`}
        </p>
      ) : null}
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="leaderboard-list">
        <strong>Leaderboard</strong>
        {board.length ? (
          <ol>
            {board.map((row) => (
              <li key={row.userId}>
                {row.name}: {row.points} points · {row.exactHits} exact · {row.adjacentHits} adjacent
              </li>
            ))}
          </ol>
        ) : (
          <p>No settled predictions yet.</p>
        )}
      </div>
    </>
  );
}

function ChatBody({ liveTick, chatEvent, matchId }) {
  const [text, setText] = useState("");
  const [messages, setMessages] = useState([]);
  const [error, setError] = useState("");
  const listRef = useRef(null);

  async function refresh() {
    const body = await api(matchApi(matchId, "/chat"));
    setMessages(body.messages || []);
  }

  useEffect(() => {
    refresh().catch((err) => setError(err.message));
  }, [liveTick, matchId]);

  useEffect(() => {
    if (!chatEvent) return;
    setMessages((prev) => (prev.some((row) => row.id === chatEvent.id) ? prev : [...prev, chatEvent]));
  }, [chatEvent]);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages]);

  async function send() {
    const next = text.trim();
    if (!next) return;
    setError("");
    try {
      await api(matchApi(matchId, "/chat"), { method: "POST", body: JSON.stringify({ text: next }) });
      setText("");
      await refresh();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <div className="chat-list" ref={listRef} aria-live="polite">
        {messages.length ? (
          messages.map((message) => (
            <p className="chat-line" key={message.id}>
              <strong>{message.name}</strong> {message.text}
            </p>
          ))
        ) : (
          <p className="sheet-sub">No messages yet.</p>
        )}
      </div>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="umpire-input-row">
        <input
          className="umpire-text-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(event) => event.key === "Enter" && send()}
          placeholder="Say something to the stands…"
          aria-label="Chat message"
        />
        <button className="umpire-send-btn" type="button" onClick={send}>
          Send
        </button>
      </div>
    </>
  );
}

function MomentOverlay({ moment, commentary, eventText, score, chase, ballLabel, onClose }) {
  const kind = moment.kind;
  const word = kind === "runout" ? "RUN OUT" : kind.toUpperCase();
  const wicket = kind === "caught" || kind === "stumped" || kind === "lbw" || kind === "runout" || kind === "bowled";
  const team = score?.battingTeam || "";
  return (
    <div className={`moment-stage ${wicket ? "is-wicket" : "is-boundary"} moment-${kind}`} role="dialog" aria-label={`${word} moment`}>
      <div className="moment-topbar">
        <span className="moment-replay-tag">Krikbuzz Live · {score?.battingTeam || "Match"}</span>
        <button className="moment-close-btn" type="button" onClick={onClose}>
          Back to pitch
        </button>
      </div>
      <div className="moment-art">
        <MomentArt kind={kind} />
      </div>
      {!wicket ? <div className="moment-rope-bar" aria-hidden="true" /> : null}
      <div className="moment-copy">
        <h1 className={`moment-word moment-word-${word.length}`}>{word}</h1>
        <p className="moment-event-line">
          <span className="moment-over">{ballLabel}</span>
          {eventText}
        </p>
        <p className="moment-commentary">{commentary}</p>
      </div>
      <div className="moment-bottom">
        <div className="moment-score-pill">
          {team} {score?.runs}/{score?.wickets} <span>({score?.overs})</span>
        </div>
        <div className="moment-need-txt">{chase ? `Need ${chase.runsNeeded} off ${chase.ballsLeft}` : `Run rate ${Number(score?.runRate || 0).toFixed(2)}`}</div>
      </div>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(() => (getToken() ? getStoredUser() : null));
  if (!user) return <AuthScreen onAuthed={setUser} />;
  return <MatchCentre user={user} onLogout={() => { clearSession(); setUser(null); }} />;
}
