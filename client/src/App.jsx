import { useEffect, useMemo, useRef, useState } from "react";
import { api, clearSession, getStoredUser, getToken, saveSession } from "./api.js";

function formatHistoryLine(stat, emptyLabel) {
  if (!stat) return emptyLabel;
  const bits = [
    `${stat.balls} balls`,
    `${stat.runs} runs`,
    `SR ${stat.strikeRate}`,
    `out ${stat.dismissals}`,
    `${stat.matches} matches`,
    `${stat.firstDate} to ${stat.lastDate}`,
  ];
  if (stat.sampleNote) bits.push(stat.sampleNote);
  return bits.join(" · ");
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
      <section className="auth-card" aria-labelledby="auth-title">
        <p className="eyebrow">Krikbuzz Live</p>
        <h1 id="auth-title">{mode === "login" ? "Sign in to follow the replay" : "Create a fan account"}</h1>
        <p className="lede">
          This stage is a labelled replay of the IPL 2026 final. History uses only matches
          played before 31 May 2026.
        </p>
        <div className="mode-switch" role="tablist" aria-label="Account mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            className={mode === "login" ? "active" : ""}
            onClick={() => setMode("login")}
          >
            Log in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "signup"}
            className={mode === "signup" ? "active" : ""}
            onClick={() => setMode("signup")}
          >
            Sign up
          </button>
        </div>
        <form onSubmit={submit}>
          {mode === "signup" && (
            <label>
              Name
              <input
                name="name"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>
          )}
          <label>
            Email
            <input
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={8}
              required
            />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary" type="submit" disabled={busy}>
            {busy ? "Please wait…" : mode === "login" ? "Log in" : "Sign up"}
          </button>
        </form>
      </section>
    </main>
  );
}

function Scoreboard({ match, connection }) {
  if (!match) return null;
  const score = match.score || {};
  const last = match.lastBall?.delivery;
  return (
    <section className="scoreboard" aria-labelledby="score-title">
      <div className="score-top">
        <p className="replay-badge">Replay · not a live broadcast</p>
        <p className={`conn conn-${connection}`} role="status">
          {connection === "live" && "Live feed connected"}
          {connection === "connecting" && "Connecting…"}
          {connection === "reconnecting" && "Reconnecting…"}
          {connection === "catching-up" && "Catching up on missed balls…"}
          {connection === "error" && "Feed error"}
        </p>
      </div>
      <h1 id="score-title">
        {score.battingTeam || match.teams?.[0]} {score.runs ?? 0}/{score.wickets ?? 0}
      </h1>
      <p className="overs">
        Overs {score.overs || "0.0"} · Run rate {score.runRate ?? 0}
        {match.currentInnings === 2 ? ` · Target ${match.targetRuns}` : ""}
      </p>
      <p className="meta">
        {match.label}. {match.venue}. Loop {match.loopNumber}. Sequence {match.lastSeq}.
      </p>
      {last && (
        <p className="this-ball">
          {last.striker} vs {last.bowler}: {describeBall(last)}
        </p>
      )}
    </section>
  );
}

function describeBall(delivery) {
  if (delivery.wicketType) return `wicket, ${delivery.wicketType}`;
  if (delivery.wides) return `wide, ${delivery.extras} extra`;
  if (delivery.noballs) return `no-ball, ${delivery.runsOffBat} off the bat`;
  if (delivery.byes) return `${delivery.byes} byes`;
  if (delivery.legbyes) return `${delivery.legbyes} leg-byes`;
  if (delivery.runsOffBat === 0) return "dot ball";
  return `${delivery.runsOffBat} run${delivery.runsOffBat === 1 ? "" : "s"}`;
}

function HistoryPanel({ history, loading }) {
  if (loading) {
    return (
      <section className="panel" aria-busy="true">
        <h2>History on this ball</h2>
        <p>Loading history…</p>
      </section>
    );
  }
  if (!history) {
    return (
      <section className="panel">
        <h2>History on this ball</h2>
        <p>No ball yet. History appears after the first delivery.</p>
      </section>
    );
  }
  return (
    <section className="panel" aria-labelledby="history-title">
      <h2 id="history-title">History on this ball</h2>
      <p className="fine">
        {history.striker.name} · {history.competitions}. Cut-off: matches before 31 May 2026.
        Samples under {history.smallSampleBalls} balls are marked small.
      </p>
      <dl className="history-list">
        <div>
          <dt>
            {history.striker.name} vs {history.bowler.name}
          </dt>
          <dd>{formatHistoryLine(history.batterVsBowler, "No prior balls in this sample.")}</dd>
        </div>
        <div>
          <dt>
            {history.striker.name} at {history.ground}
          </dt>
          <dd>{formatHistoryLine(history.batterAtGround, "No prior innings at this ground in this sample.")}</dd>
        </div>
        <div>
          <dt>
            {history.striker.name} in the {history.phase}
          </dt>
          <dd>{formatHistoryLine(history.batterByPhase, "No prior balls in this phase.")}</dd>
        </div>
      </dl>
      {history.similarChases && history.similarChases.situations > 0 && (
        <p className="similar">
          {history.similarChases.label}: {history.similarChases.situations} IPL chases, won{" "}
          {history.similarChases.won}, lost {history.similarChases.lost}. Filter:{" "}
          {history.similarChases.filter}. {history.similarChases.note}
        </p>
      )}
    </section>
  );
}

function BallFeed({ balls }) {
  if (!balls.length) {
    return (
      <section className="panel">
        <h2>Ball feed</h2>
        <p>Waiting for the first ball of this replay.</p>
      </section>
    );
  }
  return (
    <section className="panel" aria-labelledby="feed-title">
      <h2 id="feed-title">Ball feed</h2>
      <ol className="feed" reversed>
        {[...balls].reverse().map((ball) => (
          <li key={ball.seq}>
            <span className="seq">#{ball.seq}</span>
            <span>
              {ball.delivery.innings}.{ball.delivery.overNo + 1}.{ball.delivery.deliveryInOver}{" "}
              {ball.delivery.striker} · {describeBall(ball.delivery)}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Scorecard({ match }) {
  if (!match?.innings?.length) {
    return (
      <section className="panel">
        <h2>Scorecard</h2>
        <p>The scorecard fills in as balls arrive.</p>
      </section>
    );
  }
  return (
    <section className="panel" aria-labelledby="card-title">
      <h2 id="card-title">Scorecard</h2>
      {match.innings.map((innings) => (
        <article key={innings.innings} className="innings-card">
          <h3>
            {innings.battingTeam} {innings.runs}/{innings.wickets} ({innings.overs})
          </h3>
          <div className="table-wrap">
            <table>
              <caption>Batting</caption>
              <thead>
                <tr>
                  <th scope="col">Batter</th>
                  <th scope="col">R</th>
                  <th scope="col">B</th>
                  <th scope="col">4s</th>
                  <th scope="col">6s</th>
                  <th scope="col">SR</th>
                </tr>
              </thead>
              <tbody>
                {innings.batting.map((batter) => (
                  <tr key={batter.name}>
                    <th scope="row">
                      {batter.name}
                      <span className="dismissal">{batter.dismissal || "not out"}</span>
                    </th>
                    <td>{batter.runs}</td>
                    <td>{batter.balls}</td>
                    <td>{batter.fours}</td>
                    <td>{batter.sixes}</td>
                    <td>{batter.strikeRate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="fine">
            Extras {innings.extras.total} (w {innings.extras.wides}, nb {innings.extras.noballs}, b{" "}
            {innings.extras.byes}, lb {innings.extras.legbyes})
          </p>
          <div className="table-wrap">
            <table>
              <caption>Bowling</caption>
              <thead>
                <tr>
                  <th scope="col">Bowler</th>
                  <th scope="col">O</th>
                  <th scope="col">M</th>
                  <th scope="col">R</th>
                  <th scope="col">W</th>
                  <th scope="col">Econ</th>
                </tr>
              </thead>
              <tbody>
                {innings.bowling.map((bowler) => (
                  <tr key={bowler.name}>
                    <th scope="row">{bowler.name}</th>
                    <td>{bowler.overs}</td>
                    <td>{bowler.maidens}</td>
                    <td>{bowler.runs}</td>
                    <td>{bowler.wickets}</td>
                    <td>{bowler.economy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      ))}
    </section>
  );
}

function MatchCentre({ user, onLogout }) {
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [loadState, setLoadState] = useState("loading");
  const [error, setError] = useState("");
  const [connection, setConnection] = useState("connecting");
  const lastSeqRef = useRef(0);
  const seenRef = useRef(new Set());

  const history = match?.lastBall?.history || balls[balls.length - 1]?.history || null;

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const snap = await api("/api/matches/demo");
        if (cancelled) return;
        setMatch(snap);
        const since = 0;
        const feed = await api(`/api/matches/demo/balls?since=${since}`);
        if (cancelled) return;
        const recent = feed.balls.slice(-60);
        setBalls(recent);
        for (const ball of feed.balls) seenRef.current.add(ball.seq);
        lastSeqRef.current = snap.lastSeq || 0;
        setLoadState(feed.balls.length ? "ready" : "empty");
      } catch (err) {
        if (!cancelled) {
          setError(err.message);
          setLoadState("error");
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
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
      setBalls((prev) => [...prev.slice(-59), ball]);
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
      setLoadState("ready");
    }

    function connect() {
      if (closed) return;
      setConnection(lastSeqRef.current ? "reconnecting" : "connecting");
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      socket = new WebSocket(
        `${protocol}://${window.location.host}/ws?matchId=demo&since=${lastSeqRef.current}`
      );
      socket.addEventListener("open", () => setConnection("catching-up"));
      socket.addEventListener("message", (event) => {
        const msg = JSON.parse(event.data);
        if (msg.type === "ball") applyBall(msg);
        if (msg.type === "caught_up") setConnection("live");
      });
      socket.addEventListener("close", () => {
        if (closed) return;
        setConnection("reconnecting");
        retry = setTimeout(connect, 1000);
      });
      socket.addEventListener("error", () => setConnection("error"));
    }

    connect();
    return () => {
      closed = true;
      clearTimeout(retry);
      if (socket) socket.close();
    };
  }, [loadState]);

  const heading = useMemo(() => `${user.name} · ${user.role}`, [user]);

  if (loadState === "loading") {
    return (
      <main className="page">
        <p role="status">Loading the match centre…</p>
      </main>
    );
  }

  if (loadState === "error") {
    return (
      <main className="page">
        <p className="error" role="alert">
          Could not load the match. {error}
        </p>
      </main>
    );
  }

  return (
    <div className="page">
      <header className="topbar">
        <p className="brand">Krikbuzz Live</p>
        <p className="who">{heading}</p>
        <button type="button" onClick={onLogout}>
          Log out
        </button>
      </header>
      <Scoreboard match={match} connection={connection} />
      <div className="grid">
        <HistoryPanel history={history} loading={false} />
        <BallFeed balls={balls} />
        <Scorecard match={match} />
      </div>
      <footer>
        <p>Data: Cricsheet (cricsheet.org), ODC-BY 1.0</p>
        <p>
          Cricsheet withholds some matches, including Afghanistan men’s matches. History never
          calls the data source at runtime.
        </p>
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
