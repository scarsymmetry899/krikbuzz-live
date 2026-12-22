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
import { BallToken, BrandMark, classifyBall, CricketBat, MicIcon, MomentArt, PhaseOval } from "./shapes.jsx";

function shortName(name) {
  if (!name) return "";
  if (name.endsWith(" Khan") || name === "M Prasidh Krishna") return name;
  if (name === "B Sai Sudharsan") return "Sudharsan";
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
  const who = `${shortName(ball.bowler)} to ${shortName(ball.striker)}`;
  if (ball.wicketType) return `${who}: wicket`;
  if (ball.wides) return `${who}: wide`;
  if (ball.noballs) return `${who}: no-ball`;
  if (ball.runsOffBat === 4) return `${who}: four`;
  if (ball.runsOffBat === 6) return `${who}: six`;
  if (ball.runsOffBat === 0) return `${who}: no run`;
  return `${who}: ${ball.runsOffBat} run${ball.runsOffBat === 1 ? "" : "s"}`;
}

function connectionLabel(connection) {
  if (connection === "reconnecting" || connection === "error") return "Reconnecting";
  if (connection === "catching-up" || connection === "connecting") return "Catching up";
  return "Following";
}

function catchupCopy(balls) {
  if (!balls.length) return { summary: "", caption: "Balls in order, not where they pitched" };
  const latest = balls[balls.length - 1];
  const prev = balls.filter((ball) => ball.overNo !== latest.overNo || ball.innings !== latest.innings);
  const current = balls.filter((ball) => ball.overNo === latest.overNo && ball.innings === latest.innings);
  if (prev.length) {
    const prevOver = prev[0].overNo + 1;
    const over = latest.overNo + 1;
    return {
      summary: `Covers rolled off · ${balls.length} missed balls landed in order: last ${prev.length} of Over ${prevOver} (previous over), then ${current.length} of Over ${over}`,
      caption: `Over ${prevOver} (previous) → Over ${over}`,
    };
  }
  return {
    summary: `Covers rolled off · ${balls.length} missed balls landed in order`,
    caption: `Over ${latest.overNo + 1}`,
  };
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

function Scorecard({ innings, striker, title }) {
  if (!innings) return <p>Waiting for the first ball</p>;
  const extras = innings.extras || {};
  return (
    <section className="desktop-scorecard phone-scorecard" id="scorecard">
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
        Extras {extras.total ?? 0} (w {extras.wides ?? 0}, nb {extras.noballs ?? 0}, b {extras.byes ?? 0}, lb {extras.legbyes ?? 0})
      </p>
      <table className="sc-table">
        <thead>
          <tr>
            <th>Bowler</th>
            <th></th>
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
              <td className="sc-how"></td>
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

function MatchCentre({ onLogout }) {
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
          if (!seenRef.current.has(msg.seq)) setMissedBalls((prev) => [...prev, msg.delivery]);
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
              setCatchNote(catchupCopy(prev).summary);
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

  const commentaryText =
    (lastRecord && commentaryBySeq[lastRecord.seq]) ||
    (last ? ballSentence(last).replace(`${last.striker} to ${last.bowler}`, `${last.bowler} to ${last.striker}`) : "Waiting for the first ball");

  const currentInnings = match?.innings?.find((innings) => innings.innings === match.currentInnings) || match?.innings?.[0];
  const firstInnings = match?.innings?.find((innings) => innings.innings === 1);
  const latestInfo = classifyBall(last);
  const pace =
    chase && match?.score?.runRate != null && chase.requiredRate != null
      ? Number(match.score.runRate) - Number(chase.requiredRate)
      : null;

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
        <button type="button" className="login-submit" onClick={load}>
          Try again
        </button>
      </main>
    );
  }

  const pitch = (
    <PitchStrip
      balls={pitchBalls}
      bowler={last?.bowler}
      striker={last?.striker}
      covered={covered}
      catchingUp={catchingUp}
      caption={catchCopy ? catchCopy.caption : "Balls in order, not where they pitched"}
      previousOverKeys={previousOverKeys}
      overRuns={runsInOver(overBalls)}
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
            <span className="commentary-over-tag">{last ? `${last.overNo + 1}.${last.deliveryInOver}` : "0.0"}</span>
            {eventLine(last)}
          </h1>
        </div>
      </div>
      <p className={`commentary-body${/before today|before this match/i.test(commentaryText) ? "" : ""}`}>
        {/before today|before this match/i.test(commentaryText) ? <span className="hist-hi">{commentaryText}</span> : commentaryText}
      </p>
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
            <span className="brand-sub">Replay · IPL 2026 final</span>
          </div>
          <div className="topbar-right">
            <span className={`conn-pill${connection === "reconnecting" || connection === "error" ? " is-reconnecting" : ""}`} role="status">
              <span className="conn-dot" />
              {connectionLabel(connection)}
            </span>
            <button className="topbar-btn" type="button" onClick={onLogout}>
              Log out
            </button>
          </div>
        </div>
      </header>

      <div className="match-shell" id="main">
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
            {chase ? (
              <div className="chase-strip">
                <div className="chase-top">
                  <div className="chase-main">
                    <Term name="The chase" /> Need {chase.runsNeeded} off {chase.ballsLeft}
                  </div>
                  <span className="pace-delta-pill">
                    CRR {Number(match.score.runRate || 0).toFixed(2)}{" "}
                    <span className={pace >= 0 ? "delta-pos" : "delta-neg"}>
                      {pace >= 0 ? "+" : ""}
                      {pace?.toFixed(2)}
                    </span>{" "}
                    vs RRR {chase.requiredRate == null ? "–" : Number(chase.requiredRate).toFixed(2)}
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
                <div className="chase-main">Run rate {Number(match?.score?.runRate ?? 0).toFixed(2)}</div>
              </div>
            )}
            {pitch}
          </section>

          <CreaseAndSpell partnership={partnership} spell={spell} striker={last?.striker} />
          <Scorecard innings={currentInnings} striker={last?.striker} />
        </div>

        <div className="col-spine mown-turf">{pitch}</div>

        <div className="col-right">
          {catchCopy ? (
            <div className="catchup-banner">
              <div>
                <span className="catchup-banner-tag">While you were away</span>
                {catchCopy.summary}
              </div>
            </div>
          ) : null}
          {commentary}
          <FeatureDock panel={panel} setPanel={setPanel} commentaryText={commentaryText} eventText={eventLine(last)} overs={match?.score?.overs} />
          <Momentum overs={overs} currentOverNo={last ? last.overNo + 1 : 1} currentRuns={runsInOver(overBalls)} />
          <div className="desktop-lower-grid">
            <HeadToHead history={history} />
            <RecentOvers overs={overs} />
          </div>
          {firstInnings && match?.currentInnings === 2 ? <Scorecard innings={firstInnings} title={`First innings · ${firstInnings.battingTeam}`} /> : null}
          <footer className="page-footer">
            <a className="scorecard-hint" href="#scorecard">
              Full scorecard below
            </a>
            <span>Data: Cricsheet (cricsheet.org), ODC-BY 1.0</span>
          </footer>
        </div>
      </div>

      <MobileDock panel={panel} setPanel={setPanel} />
      {panel ? <FeatureSheet panel={panel} setPanel={setPanel} commentaryText={commentaryText} eventText={eventLine(last)} overs={match?.score?.overs} /> : null}
      {moment ? (
        <MomentOverlay
          moment={moment}
          commentary={commentaryText}
          eventText={eventLine(moment.ball.delivery)}
          score={match?.score}
          chase={chase}
          onClose={() => setMoment(null)}
        />
      ) : null}
    </>
  );
}

function CreaseAndSpell({ partnership, spell, striker }) {
  const max = Math.max(1, ...(partnership?.batters.map((batter) => batter.runs) || [1]));
  const spellRuns = spell.slots.reduce((sum, slot) => sum + (slot?.runs || 0), 0);
  const spellWkts = spell.slots.reduce((sum, slot) => sum + (slot?.wickets || 0), 0);
  return (
    <section className="section-block">
      <div className="section-head">
        <h2 className="section-title">
          <Term name="At the crease" />
        </h2>
        <span className="section-meta">{partnership ? `Partnership ${partnership.runs} from ${partnership.balls}` : ""}</span>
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
            <span className="spell-bowler-name">{spell.bowler || "Bowler"}</span>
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

function Momentum({ overs, currentOverNo, currentRuns }) {
  const maxRuns = Math.max(12, ...overs.map((over) => over.runs), 1);
  return (
    <section className="momentum-strip" aria-label="Innings momentum">
      <div className="momentum-head">
        <span className="momentum-title">Over momentum</span>
        <span className="momentum-sub">
          Runs per over · Latest: Ov {currentOverNo} ({currentRuns} runs)
        </span>
      </div>
      <div className="momentum-bars">
        {overs.map((over) => {
          const pct = Math.max(16, Math.round((over.runs / maxRuns) * 100));
          return (
            <div className="mom-col" key={`${over.innings}-${over.overNo}`}>
              <span className="mom-val">{over.runs}</span>
              <div className="mom-bar-wrap">
                <div className={`mom-bar${over.runs >= 12 ? " is-big" : ""}${over.overNo + 1 === currentOverNo ? " is-current" : ""}`} style={{ height: `${pct}%` }}>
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
              <div className="h2h-lbl">SR</div>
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

function FeatureSheet({ panel, setPanel, commentaryText, eventText, overs }) {
  const titles = {
    mic: ["Stump mic", "Listen to replay commentary"],
    umpire: ["Third umpire", "Ask about this match or player history by voice or text"],
    predict: ["Call the over", "Predict runs in the next over · Locks at over start"],
    stands: ["The stands", "Match chat during the replay"],
  };
  const [title, sub] = titles[panel];
  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.target === event.currentTarget && setPanel(null)}>
      <div className="sheet-panel">
        <div className="sheet-head">
          <div>
            <h2 className="sheet-title">{title}</h2>
            <div className="sheet-sub">{sub}</div>
          </div>
          <button className="sheet-close" type="button" onClick={() => setPanel(null)}>
            Close
          </button>
        </div>
        {panel === "mic" ? <ListenBody text={commentaryText} eventText={eventText} overs={overs} /> : null}
        {panel === "umpire" ? <AskBody /> : null}
        {panel === "predict" ? <PredictBody /> : null}
        {panel === "stands" ? <ChatBody /> : null}
      </div>
    </div>
  );
}

function ListenBody({ text, eventText, overs }) {
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [auto, setAuto] = useState(false);
  const bars = [35, 62, 84, 48, 95, 70, 40, 88, 66, 52, 78, 92, 58, 44, 72, 82, 36, 60, 48, 30];
  function play() {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text || "");
    utter.rate = speed;
    utter.onend = () => setPlaying(false);
    window.speechSynthesis.speak(utter);
    setPlaying(true);
  }
  return (
    <>
      <div className="mic-player-box">
        <div className="mic-now-line">
          {playing ? "Playing" : "Ready"} · {overs} {eventText}
        </div>
        <div className="mic-controls-row">
          <button className="mic-play-btn" type="button" aria-label={playing ? "Pause audio commentary" : "Play audio commentary"} onClick={() => (playing ? (window.speechSynthesis?.cancel(), setPlaying(false)) : play())}>
            {playing ? "❚❚" : "▶"}
          </button>
          <div className="mic-wave" aria-hidden="true">
            {bars.map((height, index) => (
              <span key={index} className={index < 12 ? "is-played" : ""} style={{ height: `${height}%` }} />
            ))}
          </div>
        </div>
      </div>
      <div className="speed-row">
        <span>Playback speed</span>
        <div className="speed-pills">
          {[0.8, 1, 1.25, 1.5].map((value) => (
            <button key={value} className={`speed-btn${speed === value ? " is-active" : ""}`} type="button" onClick={() => setSpeed(value)}>
              {value}×
            </button>
          ))}
        </div>
      </div>
      <div className="toggle-row">
        <span>Auto-read every ball</span>
        <button className="toggle-pill" type="button" onClick={() => setAuto((value) => !value)}>
          {auto ? "On" : "Off"}
        </button>
      </div>
    </>
  );
}

function AskBody() {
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
    <>
      {answer ? (
        <div className="umpire-answer">
          <div className="umpire-q">You asked: “{question}”</div>
          <p className="umpire-a">{answer}</p>
        </div>
      ) : null}
      <div className="umpire-chips">
        {chips.map((chip) => (
          <button key={chip} className="umpire-chip" type="button" onClick={() => ask(chip)}>
            {chip}
          </button>
        ))}
      </div>
      <div className="umpire-input-row">
        <button className="umpire-mic-btn" type="button" aria-label="Ask Third umpire by voice">
          <MicIcon size={22} />
        </button>
        <input className="umpire-text-input" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask a question about the match…" aria-label="Ask Third umpire by text" />
        <button className="umpire-send-btn" type="button" onClick={() => ask(question)}>
          Ask
        </button>
      </div>
    </>
  );
}

function PredictBody() {
  const [pick, setPick] = useState("");
  return (
    <>
      <div className="predict-buckets" role="radiogroup" aria-label="Predicted runs">
        {[
          ["0–5", "Tight over"],
          ["6–10", "Middle"],
          ["11+", "Big over"],
        ].map(([range, label]) => (
          <button key={range} className={`bucket-btn${pick === range ? " is-picked" : ""}`} type="button" onClick={() => setPick(range)}>
            <span className="bucket-range">{range}</span>
            <span className="bucket-lbl">{pick === range ? "Picked" : label}</span>
          </button>
        ))}
      </div>
      <div className="predict-rules">
        Locks at over start · <strong>10 points</strong> exact, <strong>3 points</strong> next bucket.
      </div>
      <div>
        Leaderboard <span className="example-badge">Example</span>
      </div>
    </>
  );
}

function ChatBody() {
  const [text, setText] = useState("");
  return (
    <>
      <div className="sheet-sub">
        Fan chat <span className="example-badge">Example</span>
      </div>
      <div className="umpire-input-row">
        <input className="umpire-text-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Say something to the stands…" aria-label="Chat message" />
        <button className="umpire-send-btn" type="button">
          Send
        </button>
      </div>
    </>
  );
}

function MomentOverlay({ moment, commentary, eventText, score, chase, onClose }) {
  const kind = moment.kind;
  const word = kind.toUpperCase();
  const wicket = kind === "caught" || kind === "stumped" || kind === "lbw";
  const team = score?.battingTeam === "Royal Challengers Bengaluru" ? "RCB" : "GT";
  return (
    <div className={`moment-stage ${wicket ? "is-wicket" : "is-boundary"} moment-${kind}`} role="dialog" aria-label={`${word} moment`}>
      <div className="moment-topbar">
        <span className="moment-replay-tag">Krikbuzz Live · Replay · IPL 2026 final</span>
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
          <span className="moment-over">{score?.overs}</span>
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
  return <MatchCentre onLogout={() => { clearSession(); setUser(null); }} />;
}
