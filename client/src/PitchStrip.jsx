import { BallMark } from "./shapes.jsx";

export default function PitchStrip({
  balls,
  bowler,
  striker,
  covered,
  catchingUp,
  missedCount,
  previousOverKeys,
}) {
  return (
    <section className="pitch-block" aria-labelledby="pitch-title">
      <div className="pitch-ends">
        <p className="end-bowler">Bowler {bowler || ""}</p>
        <p id="pitch-title">22 yards</p>
        <p className="end-striker mobile-striker">Striker {striker || ""}</p>
      </div>
      {catchingUp ? (
        <p className="away-banner">WHILE YOU WERE AWAY</p>
      ) : null}
      <div className={`pitch-strip ${covered ? "covered" : ""} ${catchingUp ? "rolling" : ""}`}>
        <svg className="pitch-ground horizontal" viewBox="0 0 660 120" role="img" aria-label="Pitch, bowler end on the left, striker end on the right">
          <rect x="0" y="10" width="660" height="100" fill="#DEC792" />
          <HorizontalCrease end="left" />
          <HorizontalCrease end="right" />
        </svg>
        <svg className="pitch-ground vertical" viewBox="0 0 120 660" role="img" aria-label="Pitch, bowler end at the top, striker end at the bottom">
          <rect x="10" y="0" width="100" height="660" fill="#DEC792" />
          <VerticalCrease end="top" />
          <VerticalCrease end="bottom" />
        </svg>
        <ol className="pitch-balls">
          {balls.map((ball, index) => {
            const key = `${ball.innings}-${ball.overNo}-${ball.deliveryInOver}-${index}`;
            const previous = previousOverKeys?.has(`${ball.innings}-${ball.overNo}`);
            return (
              <li key={key} className={previous ? "previous-over" : ""}>
                <BallMark ball={ball} />
              </li>
            );
          })}
        </ol>
        {covered ? <div className="covers" aria-hidden="true" /> : null}
      </div>
      <p className="end-striker desktop-striker">Striker {striker || ""}</p>
      <p className="pitch-note">
        {catchingUp
          ? `Covers rolled off · ${missedCount} missed balls landed in order`
          : "Balls in order, not where they pitched"}
      </p>
    </section>
  );
}

function HorizontalCrease({ end }) {
  const bowling = end === "left" ? 42 : 618;
  const inward = end === "left" ? 1 : -1;
  const popping = bowling + inward * 40;
  const back = bowling - inward * 14;
  return (
    <g fill="none" stroke="#0D2033" strokeWidth="1.6">
      <path d={`M${bowling} 28 V92`} />
      <path d={`M${popping} 12 V108`} />
      <path d={`M${back} 22 H${popping}`} />
      <path d={`M${back} 98 H${popping}`} />
      <path d={`M${bowling} 46 V54 M${bowling} 56 V64 M${bowling} 66 V74`} strokeWidth="2.4" />
    </g>
  );
}

function VerticalCrease({ end }) {
  const bowling = end === "top" ? 56 : 604;
  const inward = end === "top" ? 1 : -1;
  const popping = bowling + inward * 40;
  const back = bowling - inward * 16;
  return (
    <g fill="none" stroke="#0D2033" strokeWidth="2">
      <path d={`M34 ${bowling} H86`} />
      <path d={`M18 ${popping} H102`} />
      <path d={`M34 ${back} V${popping}`} />
      <path d={`M86 ${back} V${popping}`} />
      <path d={`M52 ${bowling} V${bowling + inward * 8} M60 ${bowling} V${bowling + inward * 8} M68 ${bowling} V${bowling + inward * 8}`} strokeWidth="2.6" />
    </g>
  );
}
