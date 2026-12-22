const STROKE = "#10243A";

export function WhiteBall({ size = 28, label }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label={label || "Ball"}>
      <circle cx="16" cy="16" r="13" fill="#F6F8F6" stroke={STROKE} strokeWidth="1.6" />
      <path d="M16 4.5 C12 10, 12 22, 16 27.5" fill="none" stroke={STROKE} strokeWidth="1.2" />
      <path d="M13.2 7.2 h5.6 M12.4 11 h7.2 M12.2 16 h7.6 M12.4 21 h7.2 M13.2 24.8 h5.6" stroke={STROKE} strokeWidth="0.8" />
    </svg>
  );
}

export function BallMark({ ball }) {
  const label = markLabel(ball);
  if (ball.wicketType) return <WicketMark type={ball.wicketType} label={label} />;
  if (ball.wides) return <UmpireSignal kind="wide" label={label} />;
  if (ball.noballs) return <UmpireSignal kind="noball" label={label} />;
  if (ball.byes) return <UmpireSignal kind="bye" label={label} />;
  if (ball.legbyes) return <UmpireSignal kind="legbye" label={label} />;
  if (ball.runsOffBat === 4) return <BoundaryMark six={false} label={label} />;
  if (ball.runsOffBat === 6) return <BoundaryMark six label={label} />;
  return (
    <span className="ball-mark" title={label}>
      <WhiteBall label={label} />
      {ball.runsOffBat > 0 ? <span className="ball-runs">{ball.runsOffBat}</span> : null}
    </span>
  );
}

function markLabel(ball) {
  if (ball.wicketType) return `Wicket, ${ball.wicketType}`;
  if (ball.wides) return "Wide";
  if (ball.noballs) return "No-ball";
  if (ball.byes) return "Bye";
  if (ball.legbyes) return "Leg bye";
  if (ball.runsOffBat === 4) return "Four";
  if (ball.runsOffBat === 6) return "Six";
  if (ball.runsOffBat === 0) return "Dot ball";
  return `${ball.runsOffBat} run${ball.runsOffBat === 1 ? "" : "s"}`;
}

function BoundaryMark({ six, label }) {
  return (
    <svg className="boundary-mark" width="34" height="30" viewBox="0 0 34 30" role="img" aria-label={label}>
      <path d="M2 24 H32" stroke="#F2B632" strokeWidth="3.5" />
      {six ? (
        <circle cx="17" cy="7" r="6" fill="#F6F8F6" stroke={STROKE} strokeWidth="1.5" />
      ) : (
        <circle cx="17" cy="18" r="6" fill="#F6F8F6" stroke={STROKE} strokeWidth="1.5" />
      )}
    </svg>
  );
}

export function CaughtHands({ label, size = 64 }) {
  return (
    <svg width={size} height={size * 0.78} viewBox="0 0 80 62" role="img" aria-label={label || "Caught"}>
      <path d="M8 48 C4 30, 16 16, 28 24 L32 42 Z" fill="#F4F7F5" stroke={STROKE} strokeWidth="2" />
      <path d="M72 48 C76 30, 64 16, 52 24 L48 42 Z" fill="#F4F7F5" stroke={STROKE} strokeWidth="2" />
      <circle cx="40" cy="30" r="12" fill="#F4F7F5" stroke={STROKE} strokeWidth="2" />
      <path d="M40 19 C36 24, 36 36, 40 41" fill="none" stroke={STROKE} strokeWidth="1.2" />
    </svg>
  );
}

export function BrokenStumps({ label, size = 56 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label={label || "Wicket"}>
      <path d="M12 42 V16 M24 42 V18 M36 42 V16" stroke={STROKE} strokeWidth="3" />
      <path d="M10 12 L20 7" stroke="#D7263D" strokeWidth="3.2" />
      <path d="M28 7 L38 12" stroke="#D7263D" strokeWidth="3.2" />
    </svg>
  );
}

export function RaisedFinger({ label, size = 56 }) {
  return (
    <svg width={size * 0.7} height={size} viewBox="0 0 36 52" role="img" aria-label={label || "LBW"}>
      <path d="M14 48 H24 V28 H20 V8" fill="none" stroke="#D7263D" strokeWidth="3" />
      <path d="M20 8 V4" stroke="#D7263D" strokeWidth="3" />
    </svg>
  );
}

function WicketMark({ type, label }) {
  if (type === "caught" || type === "caught and bowled") {
    return <CaughtHands label={label} size={34} />;
  }
  if (type === "lbw") return <RaisedFinger label={label} size={32} />;
  return <BrokenStumps label={label} size={32} />;
}

export function UmpireSignal({ kind, label }) {
  return (
    <svg width="36" height="32" viewBox="0 0 36 32" role="img" aria-label={label}>
      <circle cx="18" cy="6" r="3.2" fill="none" stroke={STROKE} strokeWidth="1.5" />
      <path d="M18 10 V20" stroke={STROKE} strokeWidth="1.6" />
      {kind === "wide" && <path d="M4 14 H32" stroke={STROKE} strokeWidth="1.8" />}
      {kind === "noball" && <path d="M18 14 H32" stroke={STROKE} strokeWidth="1.8" />}
      {kind === "bye" && <path d="M18 12 V4" stroke={STROKE} strokeWidth="1.8" />}
      {kind === "legbye" && (
        <>
          <path d="M18 20 L12 28" stroke={STROKE} strokeWidth="1.6" />
          <path d="M18 20 L24 24 L24 30" stroke={STROKE} strokeWidth="1.6" />
          <circle cx="24" cy="22" r="2" fill={STROKE} />
        </>
      )}
    </svg>
  );
}

export function PartnershipBats({ batters }) {
  const max = Math.max(1, ...batters.map((batter) => batter.runs));
  return (
    <div className="partnership-bats">
      {batters.map((batter) => (
        <div key={batter.name} className="bat-row">
          <svg width="18" height={28 + (batter.runs / max) * 36} viewBox="0 0 18 64" aria-hidden="true">
            <rect x="6" y="1" width="6" height="16" rx="1" fill="#F6F8F6" stroke={STROKE} strokeWidth="1.2" />
            <path d="M3 17 H15 L14 62 H4 Z" fill="#DCC590" stroke={STROKE} strokeWidth="1.4" />
          </svg>
          <span>
            {batter.name}: {batter.runs}
          </span>
        </div>
      ))}
    </div>
  );
}

export function FieldOval({ powerplay }) {
  return (
    <svg className="field-oval" viewBox="0 0 120 80" role="img" aria-label={powerplay ? "Powerplay field" : "Field"}>
      <ellipse cx="60" cy="40" rx="54" ry="34" fill="#0E5A3C" stroke="#F6F8F6" strokeWidth="1.5" />
      <ellipse
        cx="60"
        cy="40"
        rx="28"
        ry="18"
        fill="none"
        stroke={powerplay ? "#F6F8F6" : "#15694A"}
        strokeWidth={powerplay ? 2.4 : 1.2}
      />
      <rect x="56" y="28" width="8" height="24" fill="#DCC590" />
    </svg>
  );
}

export function SpellSlots({ spell }) {
  return (
    <ol className="spell-slots">
      {spell.slots.map((slot, index) => (
        <li key={index} className={slot ? "filled" : ""}>
          {slot ? `${slot.runs}/${slot.wickets}` : "–"}
        </li>
      ))}
    </ol>
  );
}

export function FallStumps({ fallen }) {
  return (
    <svg width="14" height="22" viewBox="0 0 14 22" role="img" aria-label={fallen ? "Wicket down" : "Stumps"}>
      <path d="M3 20 V4 M7 20 V3 M11 20 V4" stroke={fallen ? "#D7263D" : STROKE} strokeWidth="1.5" />
    </svg>
  );
}
