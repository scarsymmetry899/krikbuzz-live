import { useEffect, useMemo, useRef, useState } from "react";
import { api, clearSession, getStoredUser, getToken, saveSession } from "./api.js";
import { formatBatterBowlerLine, formatBatterHistoryLine } from "./historyFormat.js";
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
import { CaughtHands, BrokenStumps, FieldOval, PartnershipBats, RaisedFinger, SpellSlots, WhiteBall } from "./shapes.jsx";

function shortName(name) {
  if (!name) return "";
  if (name.endsWith(" Khan") || name === "M Prasidh Krishna" || name === "B Sai Sudharsan") {
    return name === "B Sai Sudharsan" ? "Sudharsan" : name;
  }
  return name.split(" ").at(-1);
}

function momentKind(ball) {
  if (!ball) return null;
  if (ball.runsOffBat === 6 && !ball.wicketType) return "six";
  if (ball.runsOffBat === 4 && !ball.wicketType) return "four";
  if (ball.wicketType === "caught" || ball.wicketType === "caught and bowled") return "caught";
  if (ball.wicketType === "stumped") return "stumped";
  if (ball.wicketType === "lbw") return "lbw";
  return null;
}

function eventLine(ball) {
  if (!ball) return "Waiting for the first ball";
  const over = `${ball.overNo + 1}.${ball.deliveryInOver}`;
  const who = `${shortName(ball.bowler)} to ${shortName(ball.striker)}`;
  if (ball.wicketType) return `${over} ${who}: wicket`;
  if (ball.wides) return `${over} ${who}: wide`;
  if (ball.noballs) return `${over} ${who}: no-ball`;
  if (ball.runsOffBat === 4) return `${over} ${who}: four`;
  if (ball.runsOffBat === 6) return `${over} ${who}: six`;
  if (ball.runsOffBat === 0) return `${over} ${who}: no run`;
  return `${over} ${who}: ${ball.runsOffBat} run${ball.runsOffBat === 1 ? "" : "s"}`;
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
    <main className="auth-shell">
      <p className="brand-mark">Krikbuzz Live</p>
      <h1>Take guard</h1>
      <p>Log in to follow the replay</p>
      <div className="mode-switch" role="tablist" aria-label="Account">
        <button type="button" role="tab" aria-selected={mode === "login"} onClick={() => setMode("login")}>
          Log in
        </button>
        <button type="button" role="tab" aria-selected={mode === "signup"} onClick={() => setMode("signup")}>
          Sign up
        </button>
      </div>
      <form onSubmit={submit}>
        {mode === "signup" ? (
          <label>
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
          </label>
        ) : null}
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            minLength={8}
            required
          />
        </label>
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}
        <button className="primary" type="submit" disabled={busy}>
          {busy ? "Please wait" : mode === "login" ? "Log in" : "Sign up"}
        </button>
      </form>
    </main>
  );
}

function Plate({ value }) {
  const previous = useRef(value);
  const changed = previous.current !== value;
  useEffect(() => {
    previous.current = value;
  }, [value]);
  return <span className={`plate ${changed ? "flip" : ""}`}>{value}</span>;
}

function ScorePlates({ runs, wickets }) {
  const text = `${runs}/${wickets}`;
  return (
    <p className="plates" aria-label={`${runs} for ${wickets}`}>
      {[...text].map((digit, index) => (
        <Plate key={`${index}-${digit}`} value={digit} />
      ))}
    </p>
  );
}

function connectionLabel(connection) {
  if (connection === "reconnecting" || connection === "error") return "Reconnecting";
  if (connection === "catching-up") return "Catching up";
  if (connection === "connecting") return "Catching up";
  return "Following";
}

function Scorecard({ innings, striker }) {
  if (!innings) return <p>Waiting for the first ball</p>;
  return (
    <div className="scorecard-block">
      <p>
        {innings.battingTeam} {innings.runs}/{innings.wickets} ({innings.overs})
      </p>
      <table>
        <caption>Batting</caption>
        <thead>
          <tr>
            <th>Batter</th>
            <th>R</th>
            <th>B</th>
            <th>4s</th>
            <th>6s</th>
          </tr>
        </thead>
        <tbody>
          {innings.batting.map((batter) => (
            <tr key={batter.name}>
              <th>
                {batter.name}
                {batter.name === striker ? " *" : ""}
                <span>{batter.out ? batter.dismissal : "Not out"}</span>
              </th>
              <td>{batter.runs}</td>
              <td>{batter.balls}</td>
              <td>{batter.fours}</td>
              <td>{batter.sixes}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table>
        <caption>Bowling</caption>
        <thead>
          <tr>
            <th>Bowler</th>
            <th>O</th>
            <th>R</th>
            <th>W</th>
          </tr>
        </thead>
        <tbody>
          {innings.bowling.map((bowler) => (
            <tr key={bowler.name}>
              <th>{bowler.name}</th>
              <td>{bowler.overs}</td>
              <td>{bowler.runs}</td>
              <td>{bowler.wickets}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MatchCentre({ user, onLogout }) {
  const [match, setMatch] = useState(null);
  const [feed, setFeed] = useState([]);
  const [loadState, setLoadState] = useState("loading");
  const [error, setError] = useState("");
  const [connection, setConnection] = useState("connecting");
  const [missedBalls, setMissedBalls] = useState([]);
  const [catchNote, setCatchNote] = useState("");
  const [moment, setMoment] = useState(null);
  const [panel, setPanel] = useState(null);
  const [commentaryBySeq, setCommentaryBySeq] = useState({});
  const lastSeqRef = useRef(0);
  const seenRef = useRef(new Set());
  const loopRef = useRef(1);
  const catchingRef = useRef(false);

  const deliveries = feed.map((ball) => ball.delivery);

  async function load() {
    setLoadState("loading");
    setError("");
    try {
      const snap = await api("/api/matches/demo");
      const balls = await api("/api/matches/demo/balls?since=0");
      const latestLoop = balls.balls.at(-1)?.loopNumber || snap.loopNumber || 1;
      const loopBalls = balls.balls.filter((ball) => ball.loopNumber === latestLoop);
      setMatch(snap);
      setFeed(loopBalls);
      const notes = {};
      for (const ball of loopBalls) {
        if (ball.commentary?.text) notes[ball.seq] = ball.commentary.text;
      }
      setCommentaryBySeq(notes);
      seenRef.current = new Set(balls.balls.map((ball) => ball.seq));
      lastSeqRef.current = snap.lastSeq || 0;
      loopRef.current = latestLoop;
      setLoadState(loopBalls.length ? "ready" : "empty");
    } catch (err) {
      setError(err.message);
      setLoadState("error");
    }
  }

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (loadState === "loading" || loadState === "error") return undefined;
    let closed = false;
    let socket;
    let retry;

    function applyBall(ball) {
      if (seenRef.current.has(ball.seq)) return;
      seenRef.current.add(ball.seq);
      lastSeqRef.current = Math.max(lastSeqRef.current, ball.seq);
      if (ball.loopNumber !== loopRef.current) {
        loopRef.current = ball.loopNumber;
        setFeed([ball]);
      } else {
        setFeed((prev) => [...prev, ball]);
      }
      if (ball.commentary?.text) {
        setCommentaryBySeq((prev) => ({ ...prev, [ball.seq]: ball.commentary.text }));
      }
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
      if (!catchingRef.current) {
        const kind = momentKind(ball.delivery);
        if (kind) setMoment({ kind, ball });
      }
    }

    function connect() {
      if (closed) return;
      setConnection(lastSeqRef.current ? "reconnecting" : "connecting");
      catchingRef.current = true;
      setMissedBalls([]);
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      socket = new WebSocket(`${protocol}://${window.location.host}/ws?matchId=demo&since=${lastSeqRef.current}`);
      socket.addEventListener("open", () => setConnection("catching-up"));
      socket.addEventListener("message", (event) => {
        const msg = JSON.parse(event.data);
        if (msg.type === "ball") {
          if (!seenRef.current.has(msg.seq)) {
            setMissedBalls((prev) => [...prev, msg.delivery]);
          }
          applyBall(msg);
        }
        if (msg.type === "commentary") {
          setCommentaryBySeq((prev) => ({ ...prev, [msg.seq]: msg.text }));
        }
        if (msg.type === "caught_up") {
          catchingRef.current = false;
          setConnection("live");
          setMissedBalls((prev) => {
            if (prev.length) {
              setCatchNote(`Covers rolled off · ${prev.length} missed balls landed in order`);
              setTimeout(() => setCatchNote(""), 8000);
            }
            return prev;
          });
        }
      });
      socket.addEventListener("close", () => {
        if (closed) return;
        setConnection("reconnecting");
        retry = setTimeout(connect, 1000);
      });
      socket.addEventListener("error", () => setConnection("reconnecting"));
    }

    connect();
    return () => {
      closed = true;
      clearTimeout(retry);
      if (socket) socket.close();
    };
  }, [loadState]);

  useEffect(() => {
    if (!moment) return undefined;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => setMoment((current) => (current ? { ...current, settled: true } : null)), reduce ? 0 : 1500);
    return () => clearTimeout(timer);
  }, [moment?.ball?.seq]);

  const lastRecord = feed[feed.length - 1] || null;
  const last = lastRecord?.delivery || null;
  const overBalls = ballsInCurrentOver(deliveries);
  const partnership = currentPartnership(deliveries);
  const spell = bowlerSpell(deliveries, last?.bowler);
  const overs = groupOvers(deliveries);
  const chase = match ? chaseEquation(match.score, match.targetRuns, match.currentInnings) : null;
  const history = match?.lastBall?.history || lastRecord?.history || null;
  const phase = last ? phaseName(last.overNo) : "Powerplay";
  const covered = connection === "reconnecting" || connection === "error";
  const catchingUp = (connection === "catching-up" || Boolean(catchNote)) && missedBalls.length > 0;
  const pitchBalls = catchingUp ? missedBalls : overBalls;
  const previousOverKeys = useMemo(() => {
    const keys = new Set();
    if (!catchingUp || !missedBalls.length) return keys;
    const latest = missedBalls[missedBalls.length - 1];
    for (const ball of missedBalls) {
      if (ball.overNo !== latest.overNo || ball.innings !== latest.innings) keys.add(`${ball.innings}-${ball.overNo}`);
    }
    return keys;
  }, [catchingUp, missedBalls]);

  const commentaryText =
    (lastRecord && commentaryBySeq[lastRecord.seq]) || (last ? ballSentence(last).replace(`${last.striker} to ${last.bowler}`, `${last.bowler} to ${last.striker}`) : "");

  const currentInnings = match?.innings?.find((innings) => innings.innings === match.currentInnings) || match?.innings?.[0];
  const firstInnings = match?.innings?.find((innings) => innings.innings === 1);

  if (loadState === "loading") {
    return (
      <main className="match-shell">
        <p role="status">Loading the match</p>
      </main>
    );
  }

  if (loadState === "error") {
    return (
      <main className="match-shell">
        <p className="error" role="alert">
          Could not load the match. {error}
        </p>
        <button type="button" className="primary" onClick={load}>
          Try again
        </button>
      </main>
    );
  }

  const pace =
    chase && match?.score?.runRate != null && chase.requiredRate != null
      ? (Number(match.score.runRate) - Number(chase.requiredRate)).toFixed(2)
      : null;

  return (
    <div className="match-shell">
      <header className="topbar">
        <p className="brand-mark">Krikbuzz Live</p>
        <p>Replay · IPL 2026 final</p>
        <p className="conn-pill" role="status">
          {connectionLabel(connection)}
        </p>
        <button type="button" onClick={onLogout}>
          Log out
        </button>
      </header>

      <div className="desk-grid">
        <div className="left-col">
        <section className="scoreboard">
          <p className="team-name">{match?.score?.battingTeam || "Waiting for the first ball"}</p>
          <ScorePlates runs={match?.score?.runs ?? 0} wickets={match?.score?.wickets ?? 0} />
          <p className="overs-line">Overs {match?.score?.overs || "0.0"}</p>
          <div className="phase-row">
            <FieldOval powerplay={phase === "Powerplay"} />
            <Term name={phase} />
          </div>
          {chase ? (
            <div className="chase-line">
              <Term name="The chase" />
              <p>
                Need {chase.runsNeeded} off {chase.ballsLeft}
              </p>
              <p className="pace-pill">
                CRR {Number(match.score.runRate || 0).toFixed(2)} {Number(pace) >= 0 ? "+" : ""}
                {pace} vs RRR {chase.requiredRate == null ? "–" : Number(chase.requiredRate).toFixed(2)}
              </p>
              <div className="chase-track" aria-label={`${match.score.runs} of ${chase.target}`}>
                <span style={{ width: `${Math.min(100, (match.score.runs / chase.target) * 100)}%` }} />
              </div>
              <p>
                {match.score.runs}/{chase.target}
              </p>
            </div>
          ) : (
            <p>Run rate {Number(match?.score?.runRate ?? 0).toFixed(2)}</p>
          )}
        </section>

          <section className="crease-block">
            <h2>
              <Term name="At the crease" />
            </h2>
            {partnership ? (
              <>
                <p>
                  Partnership {partnership.runs} from {partnership.balls}
                </p>
                <ul className="crease-list">
                  {partnership.batters.map((batter) => (
                    <li key={batter.name}>
                      {batter.name}
                      {batter.name === last?.striker ? " *" : ""} {batter.runs}
                    </li>
                  ))}
                </ul>
                <PartnershipBats batters={partnership.batters} />
              </>
            ) : (
              <p>Waiting for the first ball</p>
            )}
            <h3>Spell</h3>
            <p>{spell.bowler || "Bowler"}</p>
            <SpellSlots spell={spell} />
          </section>

          <section className="current-scorecard">
            <h2>Scorecard</h2>
            <Scorecard innings={currentInnings} striker={last?.striker} />
          </section>
        </div>

        <div className="pitch-col">
          {catchNote ? <p className="away-banner">{catchNote}</p> : null}
          <PitchStrip
            balls={pitchBalls}
            bowler={last?.bowler}
            striker={last?.striker}
            covered={covered}
            catchingUp={catchingUp}
            missedCount={missedBalls.length}
            previousOverKeys={previousOverKeys}
          />
        </div>

        <div className="right-col">
          <section className="commentary-hero" aria-live="polite">
            <DeliveryBadge ball={last} />
            <div>
              <p className="event-line">{eventLine(last)}</p>
              <p className={`commentary-text ${/before today|before this match/i.test(commentaryText) ? "history-link" : ""}`}>
                {commentaryText || "Waiting for the first ball"}
              </p>
            </div>
          </section>

          <FeatureDock panel={panel} setPanel={setPanel} commentaryText={commentaryText} />

          <section className="momentum">
            <h2>Over momentum</h2>
            <ol>
              {overs.map((over) => (
                <li key={`${over.innings}-${over.overNo}`}>
                  <span className="bar-runs">{over.runs}</span>
                  <span className="bar" style={{ height: `${Math.max(8, Math.min(over.runs, 24) * 4)}px` }} />
                  {over.balls.some((ball) => isTeamWicket(ball)) ? <span className="wicket-dot" aria-label="Wicket in this over" /> : null}
                  <span className="bar-label">{over.overNo + 1}</span>
                </li>
              ))}
            </ol>
          </section>

          <section className="h2h">
            <h2>Head to head</h2>
            <p className="muted">Record before today</p>
            {history ? (
              <>
                <p>
                  {history.striker.name} v {history.bowler.name}. {formatBatterBowlerLine(history.batterVsBowler, "No prior balls in this sample.")}
                </p>
                <p>At this ground. {formatBatterHistoryLine(history.batterAtGround, "No prior balls at this ground.")}</p>
              </>
            ) : (
              <p>Waiting for the first ball</p>
            )}
          </section>

          <section className="recent">
            <h2>Recent overs</h2>
            <ol className="recent-overs">
              {overs.slice(-6).map((over) => (
                <li key={`${over.innings}-${over.overNo}`}>
                  Over {over.overNo + 1}: {runsInOver(over.balls)} runs
                </li>
              ))}
            </ol>
          </section>

          {firstInnings && match?.currentInnings === 2 ? (
            <section className="first-card">
              <h2>First innings scorecard</h2>
              <Scorecard innings={firstInnings} />
            </section>
          ) : null}
        </div>
      </div>

      <footer>
        <p>Data: Cricsheet (cricsheet.org), ODC-BY 1.0</p>
        <p className="signed-in">{user.name}</p>
      </footer>

      {moment ? <MomentOverlay moment={moment} commentary={commentaryText} score={match?.score} onClose={() => setMoment(null)} /> : null}
    </div>
  );
}

function DeliveryBadge({ ball }) {
  if (!ball) return <span className="delivery-badge">–</span>;
  const wicket = Boolean(ball.wicketType);
  const boundary = ball.runsOffBat === 4 || ball.runsOffBat === 6;
  return (
    <span className={`delivery-badge ${wicket ? "wicket" : ""} ${boundary ? "boundary" : ""}`}>
      {wicket ? "W" : ball.wides ? "wd" : ball.runsOffBat}
    </span>
  );
}

function FeatureDock({ panel, setPanel, commentaryText }) {
  const features = [
    ["listen", "Stump mic", "Listen"],
    ["ask", "Third umpire", "Ask · mic"],
    ["predict", "Call the over", "Predict"],
    ["chat", "The stands", "Chat"],
  ];
  return (
    <section className="feature-dock">
      <div className="dock-tabs">
        {features.map(([id, title, subtitle]) => (
          <button key={id} type="button" aria-pressed={panel === id} onClick={() => setPanel(panel === id ? null : id)}>
            <strong>{title}</strong>
            <span>{subtitle}</span>
          </button>
        ))}
      </div>
      {panel === "listen" ? <ListenPanel text={commentaryText} /> : null}
      {panel === "ask" ? <AskPanel /> : null}
      {panel === "predict" ? <PredictPanel /> : null}
      {panel === "chat" ? <ChatPanel /> : null}
    </section>
  );
}

function ListenPanel({ text }) {
  const [speed, setSpeed] = useState(1);
  const [auto, setAuto] = useState(false);
  function speak() {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text || "");
    utter.rate = speed;
    window.speechSynthesis.speak(utter);
  }
  return (
    <div className="panel">
      <button type="button" onClick={speak}>
        Play
      </button>
      <button type="button" onClick={() => window.speechSynthesis?.cancel()}>
        Pause
      </button>
      {[0.8, 1, 1.25, 1.5].map((value) => (
        <button key={value} type="button" aria-pressed={speed === value} onClick={() => setSpeed(value)}>
          {value}×
        </button>
      ))}
      <label className="check">
        <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
        Auto-read
      </label>
    </div>
  );
}

function AskPanel() {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const chips = ["What is the score?", "Who is the top scorer?", "How many runs are needed?"];
  async function ask(text) {
    setQuestion(text);
    try {
      const result = await api("/api/matches/demo/ask", { method: "POST", body: JSON.stringify({ question: text }) });
      setAnswer(result.answer);
    } catch (err) {
      setAnswer(err.status === 501 ? "Ask the match is not on this server yet." : err.message);
    }
  }
  return (
    <div className="panel">
      <button type="button" className="mic" aria-label="Ask by voice">
        Mic
      </button>
      <label>
        Question
        <input value={question} onChange={(e) => setQuestion(e.target.value)} />
      </label>
      <button type="button" className="primary" onClick={() => ask(question)}>
        Ask
      </button>
      <div className="chips">
        {chips.map((chip) => (
          <button key={chip} type="button" onClick={() => ask(chip)}>
            {chip}
          </button>
        ))}
      </div>
      {answer ? <p className="answer">{answer}</p> : null}
    </div>
  );
}

function PredictPanel() {
  const [pick, setPick] = useState("");
  return (
    <div className="panel">
      <p>Locks at over start</p>
      <p>10 points exact, 3 points next bucket</p>
      <div className="chips">
        {["0–5", "6–10", "11+"].map((bucket) => (
          <button key={bucket} type="button" aria-pressed={pick === bucket} onClick={() => setPick(bucket)}>
            {bucket}
          </button>
        ))}
      </div>
      <p>
        Leaderboard <span className="example">Example</span>
      </p>
    </div>
  );
}

function ChatPanel() {
  const [text, setText] = useState("");
  return (
    <div className="panel">
      <p>
        Fan chat <span className="example">Example</span>
      </p>
      <label>
        Message
        <input value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <button type="button" className="primary">
        Send
      </button>
    </div>
  );
}

function MomentOverlay({ moment, commentary, score, onClose }) {
  const kind = moment.kind;
  const word = kind.toUpperCase();
  const wicket = kind === "caught" || kind === "stumped" || kind === "lbw";
  return (
    <div className={`moment ${wicket ? "wicket-moment" : "boundary-moment"}`} role="dialog" aria-label={word}>
      <div className="moment-art">
        {kind === "caught" ? <CaughtHands size={220} label="Caught" /> : null}
        {kind === "stumped" ? <BrokenStumps size={200} label="Stumped" /> : null}
        {kind === "lbw" ? <RaisedFinger size={220} label="LBW" /> : null}
        {kind === "four" || kind === "six" ? <WhiteBall size={180} label={word} /> : null}
      </div>
      <div className="moment-copy">
        <p className="moment-word">{word}</p>
        <p>{commentary}</p>
        <button type="button" className="primary" onClick={onClose}>
          Back to pitch
        </button>
      </div>
      {!wicket ? <div className="rope-edge" /> : null}
      <p className="moment-score">
        {score?.runs}/{score?.wickets}
      </p>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(() => (getToken() ? getStoredUser() : null));
  if (!user) return <AuthScreen onAuthed={setUser} />;
  return (
    <MatchCentre
      user={user}
      onLogout={() => {
        clearSession();
        setUser(null);
      }}
    />
  );
}
