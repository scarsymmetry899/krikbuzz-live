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
  phaseName,
  runsInOver,
} from "./matchMath.js";
import PitchStrip from "./PitchStrip.jsx";
import Term from "./Term.jsx";
import { FallStumps, FieldOval, PartnershipBats, SpellSlots } from "./shapes.jsx";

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
      <h1>Take guard</h1>
      <p>Log in to follow the match</p>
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

function connectionText(connection, missed) {
  if (connection === "reconnecting" || connection === "error") return "Connection lost. Reconnecting.";
  if (connection === "catching-up") return `Catching you up: ${missed} balls missed`;
  if (connection === "connecting") return "Connecting";
  return "Following the replay";
}

function MatchCentre({ user, onLogout }) {
  const [match, setMatch] = useState(null);
  const [deliveries, setDeliveries] = useState([]);
  const [loadState, setLoadState] = useState("loading");
  const [error, setError] = useState("");
  const [connection, setConnection] = useState("connecting");
  const [missed, setMissed] = useState(0);
  const [inningsTab, setInningsTab] = useState(1);
  const lastSeqRef = useRef(0);
  const seenRef = useRef(new Set());
  const loopRef = useRef(1);
  const missedRef = useRef(0);

  async function load() {
    setLoadState("loading");
    setError("");
    try {
      const snap = await api("/api/matches/demo");
      const feed = await api("/api/matches/demo/balls?since=0");
      const latestLoop = feed.balls.at(-1)?.loopNumber || snap.loopNumber || 1;
      const loopBalls = feed.balls.filter((ball) => ball.loopNumber === latestLoop);
      setMatch(snap);
      setDeliveries(loopBalls.map((ball) => ball.delivery));
      seenRef.current = new Set(feed.balls.map((ball) => ball.seq));
      lastSeqRef.current = snap.lastSeq || 0;
      loopRef.current = latestLoop;
      setInningsTab(snap.currentInnings || 1);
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
        setDeliveries([ball.delivery]);
      } else {
        setDeliveries((prev) => [...prev, ball.delivery]);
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
            }
          : prev
      );
      setInningsTab(ball.currentInnings || 1);
      setLoadState("ready");
    }

    function connect() {
      if (closed) return;
      setConnection(lastSeqRef.current ? "reconnecting" : "connecting");
      missedRef.current = 0;
      setMissed(0);
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      socket = new WebSocket(
        `${protocol}://${window.location.host}/ws?matchId=demo&since=${lastSeqRef.current}`
      );
      socket.addEventListener("open", () => setConnection("catching-up"));
      socket.addEventListener("message", (event) => {
        const msg = JSON.parse(event.data);
        if (msg.type === "ball") {
          if (!seenRef.current.has(msg.seq)) {
            missedRef.current += 1;
            setMissed(missedRef.current);
          }
          applyBall(msg);
        }
        if (msg.type === "caught_up") setConnection("live");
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

  const last = deliveries[deliveries.length - 1] || null;
  const overBalls = ballsInCurrentOver(deliveries);
  const partnership = currentPartnership(deliveries);
  const spell = bowlerSpell(deliveries, last?.bowler);
  const overs = groupOvers(deliveries);
  const chase = match ? chaseEquation(match.score, match.targetRuns, match.currentInnings) : null;
  const history = match?.lastBall?.history || null;
  const phase = last ? phaseName(last.overNo) : "Powerplay";
  const covered = connection === "reconnecting" || connection === "error";
  const announcement = last ? ballSentence(last) : "Waiting for the first ball";

  const selectedInnings = useMemo(() => {
    return match?.innings?.find((innings) => innings.innings === inningsTab) || match?.innings?.[0] || null;
  }, [match, inningsTab]);

  if (loadState === "loading") {
    return (
      <main className="page">
        <p role="status">Loading the match</p>
      </main>
    );
  }

  if (loadState === "error") {
    return (
      <main className="page">
        <p className="error" role="alert">
          Could not load the match. {error}
        </p>
        <button type="button" className="primary" onClick={load}>
          Try again
        </button>
      </main>
    );
  }

  return (
    <div className="page">
      <header className="topbar">
        <p className="brand">Krikbuzz Live</p>
        <p>Replay: IPL 2026 final</p>
        <p role="status">{connectionText(connection, missed)}</p>
        <p>
          {user.name}
          <button type="button" onClick={onLogout}>
            Log out
          </button>
        </p>
      </header>

      <section className="scoreboard">
        <p>{match?.score?.battingTeam || "Waiting for the first ball"}</p>
        <ScorePlates runs={match?.score?.runs ?? 0} wickets={match?.score?.wickets ?? 0} />
        <p>Overs {match?.score?.overs || "0.0"}</p>
        {chase ? (
          <p>
            <Term name="The chase" />: Need {chase.runsNeeded} off {chase.ballsLeft} balls. Target {chase.target}.
            Required rate {chase.requiredRate ?? "–"}
          </p>
        ) : (
          <p>Run rate {match?.score?.runRate ?? 0}</p>
        )}
        <div className="phase-row">
          <FieldOval powerplay={phase === "Powerplay"} />
          <Term name={phase} />
        </div>
      </section>

      <div className="spine">
        <div className="left-col">
          <PitchStrip
            balls={overBalls}
            bowler={last?.bowler}
            striker={last?.striker}
            covered={covered}
          />
          <p className="latest" aria-live="polite">
            {loadState === "empty" ? "Waiting for the first ball" : announcement}
          </p>
          <p className="commentary-home">Commentary will sit here.</p>
          <section>
            <h2>
              <Term name="At the crease" />
            </h2>
            {partnership ? (
              <>
                <p>
                  <Term name="Partnership" /> {partnership.runs} runs, {partnership.balls} ball{partnership.balls === 1 ? "" : "s"}
                </p>
                <PartnershipBats batters={partnership.batters} />
              </>
            ) : (
              <p>Waiting for the first ball</p>
            )}
            <h3>
              <Term name="Spell" />
            </h3>
            <p>{spell.bowler || "Bowler"}</p>
            <SpellSlots spell={spell} />
          </section>
        </div>

        <div className="right-col">
          <section>
            <h2>Head to head</h2>
            {history ? (
              <>
                <p>
                  {history.striker.name} v {history.bowler.name}.{" "}
                  {formatBatterBowlerLine(history.batterVsBowler, "No prior balls in this sample.")}
                </p>
                <p>
                  At this ground. {formatBatterHistoryLine(history.batterAtGround, "No prior balls at this ground.")}
                </p>
                <p>
                  {history.phase === "powerplay" ? "Powerplay" : history.phase === "middle" ? "Middle overs" : "Death overs"}. {formatBatterHistoryLine(history.batterByPhase, "No prior balls in this phase.")}
                </p>
              </>
            ) : (
              <p>Waiting for the first ball</p>
            )}
          </section>
          <section>
            <h2>Recent overs</h2>
            {overs.length ? (
              <ol className="recent-overs">
                {overs.slice(-6).map((over) => (
                  <li key={`${over.innings}-${over.overNo}`}>
                    Over {over.overNo + 1}: {over.runs} runs, {over.balls.length} balls
                  </li>
                ))}
              </ol>
            ) : (
              <p>Waiting for the first ball</p>
            )}
            {overBalls.length ? <p>This over: {runsInOver(overBalls)} runs</p> : null}
          </section>
        </div>
      </div>

      <section className="scorecard">
        <h2>Scorecard</h2>
        <div className="innings-switch">
          {(match?.innings || []).map((innings) => (
            <button
              key={innings.innings}
              type="button"
              aria-pressed={inningsTab === innings.innings}
              onClick={() => setInningsTab(innings.innings)}
            >
              {innings.battingTeam}
            </button>
          ))}
        </div>
        {selectedInnings ? (
          <>
            <p>
              {selectedInnings.battingTeam} {selectedInnings.runs}/{selectedInnings.wickets} ({selectedInnings.overs})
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
                {selectedInnings.batting.map((batter) => (
                  <tr key={batter.name}>
                    <th>
                      {batter.name}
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
            <p>
              <Term name="Extras" /> {selectedInnings.extras.total}
            </p>
            <table>
              <caption>Bowling</caption>
              <thead>
                <tr>
                  <th>Bowler</th>
                  <th>O</th>
                  <th>M</th>
                  <th>R</th>
                  <th>W</th>
                </tr>
              </thead>
              <tbody>
                {selectedInnings.bowling.map((bowler) => (
                  <tr key={bowler.name}>
                    <th>{bowler.name}</th>
                    <td>{bowler.overs}</td>
                    <td>{bowler.maidens}</td>
                    <td>{bowler.runs}</td>
                    <td>{bowler.wickets}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h3>
              <Term name="Fall of wickets" />
            </h3>
            <ol className="fall">
              {selectedInnings.fallOfWickets.map((item) => (
                <li key={item.wicket}>
                  <FallStumps fallen />
                  {item.runs}/{item.wicket} ({item.overs}), {item.player}
                </li>
              ))}
            </ol>
          </>
        ) : (
          <p>Waiting for the first ball</p>
        )}
      </section>

      <footer>
        <p>Data: Cricsheet (cricsheet.org), ODC-BY 1.0</p>
      </footer>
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
