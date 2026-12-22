import { BallToken, classifyBall, PitchSvg } from "./shapes.jsx";
import { PitchDots } from "./PitchMap.jsx";
import { formatBallLabel } from "./overLabel.js";

function brokenKind(ball) {
  if (!ball?.wicketType) return false;
  const kind = ball.wicketType.toLowerCase();
  return kind === "bowled" || kind === "stumped" || kind === "run out" || kind === "hit wicket";
}

function Slots({ balls, previousOverKeys, vertical }) {
  const slots = Math.max(vertical ? balls.length : 6, balls.length);
  const items = [];
  for (let i = 0; i < slots; i += 1) {
    const ball = balls[i];
    if (!ball) {
      items.push(
        <div className="pitch-ball-slot" key={`empty-${i}`}>
          <div className="ball-slot-empty" aria-hidden="true" />
        </div>
      );
      continue;
    }
    const info = classifyBall(ball);
    const latest = i === balls.length - 1;
    const previous = previousOverKeys?.has(`${ball.innings}-${ball.overNo}`);
    items.push(
      <div className={`pitch-ball-slot${previous ? " is-prev-over" : ""}`} key={`${ball.innings}-${ball.overNo}-${ball.deliveryInOver}-${i}`}>
        <div className={`ball-token-wrap${latest ? " is-latest" : ""}`}>
          <BallToken kind={info.kind} />
        </div>
        <span className={`ball-chip${info.isWicket ? " is-wicket" : ""}${info.isBoundary ? " is-boundary" : ""}${latest ? " is-latest-chip" : ""}`}>
          {info.chip}
        </span>
      </div>
    );
  }
  return items;
}

export default function PitchStrip({
  balls,
  bowler,
  striker,
  covered,
  catchingUp,
  caption,
  previousOverKeys,
  overRuns,
  tagsByIndex,
}) {
  const broken = brokenKind(balls[balls.length - 1]);
  return (
    <>
      <div className="pitch-stage-horiz">
        <div className="pitch-meta-row">
          <span>
            Bowler <strong>{bowler || "—"}</strong>
          </span>
          <span className="pitch-over-total">
            {formatBallLabel(balls[balls.length - 1])} · {overRuns === 1 ? "1 run this over" : `${overRuns} runs this over`}
          </span>
          <span>
            Striker <strong>{striker || "—"}</strong>
          </span>
        </div>
        <div className="horiz-pitch-frame">
          <PitchSvg broken={broken} />
          <PitchDots balls={balls} tagsByIndex={tagsByIndex} />
          <div className="pitch-balls-horiz">
            <Slots balls={balls} previousOverKeys={previousOverKeys} />
          </div>
          {covered ? (
            <div className="pitch-covers">
              <div className="pitch-covers-title">Pitch covers on</div>
              <div className="pitch-covers-sub">Reconnecting</div>
            </div>
          ) : null}
        </div>
        <div className="pitch-caption-row">
          <span>{caption}</span>
        </div>
      </div>

      <div className="col-spine-inner">
        <div className="vert-end-bar">
          <span>
            <span className="vert-end-role">Bowler</span>
            {bowler || "—"}
          </span>
        </div>
        <div className="vert-pitch-frame">
          <PitchSvg vertical broken={broken} />
          <PitchDots balls={balls} tagsByIndex={tagsByIndex} vertical />
          <div className="pitch-balls-vert">
            <Slots balls={balls} previousOverKeys={previousOverKeys} vertical />
          </div>
          {covered ? (
            <div className="pitch-covers">
              <div className="pitch-covers-title">Pitch covers on</div>
              <div className="pitch-covers-sub">Reconnecting</div>
            </div>
          ) : null}
        </div>
        <div className="vert-end-bar bottom">
          <span>
            <span className="vert-end-role">Striker</span>
            {striker || "—"}
          </span>
        </div>
        <p className="vert-pitch-note">{caption}</p>
      </div>
    </>
  );
}
