const INK = "#0D2033";

export function BrandMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="#F6F8F6" stroke="#083825" strokeWidth="2" />
      <path d="M6.5 6.5 C10 10, 14 14, 17.5 17.5" fill="none" stroke="#0E5A3C" strokeWidth="2" strokeDasharray="2.5 2" />
    </svg>
  );
}

export function MicIcon({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="2" width="6" height="12" rx="3" fill="currentColor" stroke="none" />
      <path d="M5 10a7 7 0 0 0 14 0" />
      <line x1="12" y1="17" x2="12" y2="21" />
      <line x1="8" y1="21" x2="16" y2="21" />
    </svg>
  );
}

export function PhaseOval({ phase }) {
  const isPP = phase === "Powerplay";
  const isDeath = phase === "Death overs";
  return (
    <svg viewBox="0 0 64 38" aria-hidden="true">
      <ellipse cx="32" cy="19" rx="29" ry="16.5" fill="rgba(8,56,37,0.55)" stroke={isDeath ? "#FFFFFF" : "rgba(246,248,246,0.58)"} strokeWidth={isDeath ? "2.2" : "1.4"} />
      <ellipse cx="32" cy="19" rx="18" ry="10.5" fill="none" stroke={isPP ? "#FFFFFF" : "rgba(246,248,246,0.58)"} strokeWidth="1.5" strokeDasharray={isPP ? "none" : "3 2.5"} />
      <rect x="30.5" y="13" width="3" height="12" rx="1" fill="#DEC792" />
    </svg>
  );
}

export function classifyBall(ball) {
  if (!ball) return { kind: "dot", chip: "0", isBoundary: false, isWicket: false };
  if (ball.wicketType) {
    const wt = ball.wicketType.toLowerCase();
    if (wt === "caught" || wt === "caught and bowled") return { kind: "caught", chip: "W", isBoundary: false, isWicket: true };
    if (wt === "lbw") return { kind: "lbw", chip: "W", isBoundary: false, isWicket: true };
    if (wt === "stumped") return { kind: "stumped", chip: "W", isBoundary: false, isWicket: true };
    return { kind: "bowled", chip: "W", isBoundary: false, isWicket: true };
  }
  if (ball.wides > 0) return { kind: "wide", chip: `${ball.wides}wd`, isBoundary: false, isWicket: false };
  if (ball.noballs > 0) return { kind: "noball", chip: `${ball.noballs}nb`, isBoundary: false, isWicket: false };
  if (ball.byes > 0) return { kind: "bye", chip: `${ball.byes}b`, isBoundary: false, isWicket: false };
  if (ball.legbyes > 0) return { kind: "legbye", chip: `${ball.legbyes}lb`, isBoundary: false, isWicket: false };
  const runs = ball.runsOffBat || 0;
  if (runs === 6) return { kind: "six", chip: "6", isBoundary: true, isWicket: false };
  if (runs === 4) return { kind: "four", chip: "4", isBoundary: true, isWicket: false };
  if (runs === 0) return { kind: "dot", chip: "0", isBoundary: false, isWicket: false };
  return { kind: `run-${runs}`, chip: String(runs), isBoundary: false, isWicket: false };
}

export function BallToken({ kind }) {
  if (kind === "dot") {
    return (
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="24" fill="#FFFFFF" stroke={INK} strokeWidth="2.8" />
        <path d="M16 18 C25 27, 37 37, 48 46" fill="none" stroke={INK} strokeWidth="2.2" strokeDasharray="3.5 2.5" />
        <path d="M20 14 C29 23, 41 33, 51 42" fill="none" stroke={INK} strokeWidth="1.4" opacity="0.55" />
      </svg>
    );
  }
  if (kind.startsWith("run-")) {
    return (
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="24" fill="#FFFFFF" stroke={INK} strokeWidth="2.8" />
        <text x="32" y="42" textAnchor="middle" fontFamily="Sofia Sans Extra Condensed, sans-serif" fontWeight="900" fontSize="32" fill={INK}>
          {kind.split("-")[1]}
        </text>
      </svg>
    );
  }
  if (kind === "four") {
    return (
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <rect x="6" y="46" width="52" height="9" rx="4.5" fill="#F2B632" stroke={INK} strokeWidth="2.4" />
        <path d="M14 46 L20 55 M24 46 L30 55 M34 46 L40 55 M44 46 L50 55" stroke={INK} strokeWidth="1.6" opacity="0.6" />
        <circle cx="32" cy="28" r="19" fill="#FFFFFF" stroke={INK} strokeWidth="2.8" />
        <text x="32" y="36" textAnchor="middle" fontFamily="Sofia Sans Extra Condensed, sans-serif" fontWeight="900" fontSize="27" fill={INK}>4</text>
      </svg>
    );
  }
  if (kind === "six") {
    return (
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <rect x="6" y="50" width="52" height="8" rx="4" fill="#F2B632" stroke={INK} strokeWidth="2.4" />
        <path d="M16 44 Q32 34 48 44" fill="none" stroke="#F2B632" strokeWidth="2.8" strokeLinecap="round" />
        <circle cx="32" cy="21" r="18" fill="#FFFFFF" stroke={INK} strokeWidth="2.8" />
        <text x="32" y="29" textAnchor="middle" fontFamily="Sofia Sans Extra Condensed, sans-serif" fontWeight="900" fontSize="26" fill={INK}>6</text>
      </svg>
    );
  }
  if (kind === "caught") {
    return (
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="27" fill="#FFFFFF" stroke="#D7263D" strokeWidth="3.4" />
        <path d="M13 31 C13 43, 21 50, 32 50 C43 50, 51 43, 51 31 C51 26, 48 24, 46 27 C45 34, 40 42, 32 42 C24 42, 19 34, 18 27 C16 24, 13 26, 13 31 Z" fill={INK} />
        <circle cx="32" cy="27" r="11.5" fill="#FFFFFF" stroke={INK} strokeWidth="2.4" />
        <path d="M24 21 C29 26, 35 28, 40 33" fill="none" stroke="#D7263D" strokeWidth="2" strokeDasharray="2.5 2" />
      </svg>
    );
  }
  if (kind === "lbw") {
    return (
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="27" fill="#FFFFFF" stroke="#D7263D" strokeWidth="3.4" />
        <rect x="21" y="12" width="7.5" height="23" rx="3.75" fill={INK} />
        <rect x="21" y="30" width="23" height="17" rx="5.5" fill={INK} />
        <rect x="29.5" y="28" width="4.5" height="7" rx="2" fill={INK} />
        <rect x="34.5" y="29" width="4.5" height="7" rx="2" fill={INK} />
        <rect x="39.5" y="30.5" width="4.2" height="6.5" rx="2" fill={INK} />
        <path d="M19 36 C19 33, 25 33, 29 36" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
        <line x1="29.5" y1="30" x2="29.5" y2="37" stroke="#FFFFFF" strokeWidth="1.3" opacity="0.55" />
        <line x1="34.5" y1="31" x2="34.5" y2="37" stroke="#FFFFFF" strokeWidth="1.3" opacity="0.55" />
        <line x1="39.5" y1="32" x2="39.5" y2="37" stroke="#FFFFFF" strokeWidth="1.3" opacity="0.55" />
      </svg>
    );
  }
  if (kind === "stumped" || kind === "bowled" || kind === "runout" || kind === "hitwicket") {
    return (
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="27" fill="#FFFFFF" stroke="#D7263D" strokeWidth="3.4" />
        <line x1="21" y1="49" x2="21" y2="25" stroke={INK} strokeWidth="4" strokeLinecap="round" />
        <line x1="32" y1="49" x2="32" y2="25" stroke={INK} strokeWidth="4" strokeLinecap="round" />
        <line x1="41" y1="49" x2="48" y2="26" stroke={INK} strokeWidth="4" strokeLinecap="round" />
        <line x1="17" y1="18" x2="29" y2="14" stroke="#D7263D" strokeWidth="3.8" strokeLinecap="round" />
        <line x1="37" y1="13" x2="49" y2="19" stroke="#D7263D" strokeWidth="3.8" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === "wide") {
    return (
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="25" fill="#FFFFFF" stroke={INK} strokeWidth="2.6" />
        <circle cx="32" cy="18" r="5" fill={INK} />
        <line x1="13" y1="28" x2="51" y2="28" stroke={INK} strokeWidth="4.5" strokeLinecap="round" />
        <line x1="32" y1="28" x2="32" y2="48" stroke={INK} strokeWidth="5" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="24" fill="#FFFFFF" stroke={INK} strokeWidth="2.6" />
      <text x="32" y="40" textAnchor="middle" fontFamily="Sofia Sans Extra Condensed, sans-serif" fontWeight="900" fontSize="24" fill={INK}>EX</text>
    </svg>
  );
}

function HandHalf() {
  const fill = "#F6F1E7";
  const palm = "#EADBC4";
  return (
    <>
      <g fill={fill} stroke={INK} strokeWidth="6" strokeLinejoin="round">
        <rect x="22" y="118" width="46" height="200" rx="23" transform="rotate(-16 45 318)" />
        <rect x="62" y="52" width="48" height="250" rx="24" transform="rotate(-7 86 302)" />
        <rect x="110" y="18" width="48" height="270" rx="24" transform="rotate(-2 134 288)" />
        <rect x="156" y="44" width="46" height="240" rx="23" transform="rotate(4 179 284)" />
      </g>
      <path d="M18 262 C14 330, 40 392, 104 414 C136 424, 166 426, 190 426 L190 330 C150 326, 118 306, 104 276 C86 250, 40 244, 18 262 Z" fill={palm} stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      <path d="M112 396 L106 440 L186 440 L190 424 Z" fill={palm} stroke={INK} strokeWidth="6" strokeLinejoin="round" />
    </>
  );
}

function Thumb() {
  return (
    <>
      <path d="M150 404 C112 392, 84 356, 80 318 C78 298, 94 288, 106 300 C118 314, 126 344, 168 362 C182 368, 176 396, 150 404 Z" fill="#EADBC4" stroke={INK} strokeWidth="6" strokeLinejoin="round" />
      <path d="M60 330 C84 366, 120 390, 160 398" fill="none" stroke={INK} strokeWidth="4" strokeLinecap="round" opacity="0.45" />
    </>
  );
}

export function MomentArt({ kind }) {
  if (kind === "six" || kind === "four") {
    const cy = kind === "six" ? 196 : 206;
    const radius = kind === "six" ? 178 : 186;
    return (
      <svg className="moment-art-svg" viewBox="0 0 390 420" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <defs>
          <radialGradient id={`ballShade-${kind}`} cx="36%" cy="30%" r="75%">
            <stop offset="0" stopColor="#FFFFFF" />
            <stop offset="0.62" stopColor="#F4F1E8" />
            <stop offset="1" stopColor="#D9D3C3" />
          </radialGradient>
        </defs>
        {kind === "six" ? <ellipse cx="195" cy="404" rx="120" ry="9" fill="#062E1E" opacity="0.45" /> : null}
        <g className={`moment-ball-${kind}`}>
          <circle cx="195" cy={cy} r={radius} fill={`url(#ballShade-${kind})`} stroke={INK} strokeWidth="8" />
          <path d={`M${195 - radius * 0.62} ${cy - radius * 0.78} C${195 - radius * 0.2} ${cy - radius * 0.3}, ${195 + radius * 0.22} ${cy + radius * 0.28}, ${195 + radius * 0.66} ${cy + radius * 0.76}`} fill="none" stroke={INK} strokeWidth="5" strokeDasharray="14 9" />
          <path d={`M${195 - radius * 0.48} ${cy - radius * 0.88} C${195 - radius * 0.06} ${cy - radius * 0.4}, ${195 + radius * 0.36} ${cy + radius * 0.18}, ${195 + radius * 0.8} ${cy + radius * 0.64}`} fill="none" stroke={INK} strokeWidth="3" strokeDasharray="10 7" opacity="0.55" />
        </g>
      </svg>
    );
  }
  if (kind === "caught") {
    return (
      <svg className="moment-art-svg" viewBox="0 0 390 420" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <defs>
          <radialGradient id="ballShadeC" cx="36%" cy="30%" r="75%">
            <stop offset="0" stopColor="#FFFFFF" />
            <stop offset="0.62" stopColor="#F4F1E8" />
            <stop offset="1" stopColor="#D9D3C3" />
          </radialGradient>
        </defs>
        <g>
          <HandHalf />
        </g>
        <g transform="translate(390 0) scale(-1 1)">
          <HandHalf />
        </g>
        <circle cx="195" cy="196" r="104" fill="url(#ballShadeC)" stroke={INK} strokeWidth="7" />
        <path d="M124 136 C156 170, 226 206, 266 250" fill="none" stroke={INK} strokeWidth="4.5" strokeDasharray="13 8" />
        <path d="M136 124 C168 158, 238 194, 278 238" fill="none" stroke={INK} strokeWidth="3" strokeDasharray="9 6" opacity="0.5" />
        <g>
          <Thumb />
        </g>
        <g transform="translate(390 0) scale(-1 1)">
          <Thumb />
        </g>
      </svg>
    );
  }
  if (kind === "lbw") {
    return (
      <svg className="moment-art-svg" viewBox="0 0 390 440" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <g fill="#F6F1E7" stroke={INK} strokeWidth="7" strokeLinejoin="round" strokeLinecap="round">
          <path d="M62 440 L62 372 L330 372 L330 440 Z" />
          <path d="M150 250 L150 40 C150 8, 236 8, 236 40 L236 250 Z" />
          <path d="M56 262 C56 226, 84 206, 122 210 L150 214 L236 214 C250 196, 292 196, 306 218 C334 222, 340 256, 330 282 L336 330 C338 356, 318 372, 294 372 L98 372 C74 372, 56 354, 56 330 Z" />
          <path d="M300 250 C330 244, 352 262, 346 290 C340 316, 314 326, 286 320 L200 320" fill="#F6F1E7" />
        </g>
        <g stroke={INK} strokeWidth="5" strokeLinecap="round" fill="none" opacity="0.7">
          <path d="M236 232 C236 262, 240 284, 236 300" />
          <path d="M282 226 C286 256, 286 282, 282 300" />
          <path d="M72 300 C130 286, 200 292, 250 306" />
        </g>
        <path d="M166 70 L166 200" stroke={INK} strokeWidth="4" strokeLinecap="round" opacity="0.18" />
      </svg>
    );
  }
  return (
    <svg className="moment-art-svg" viewBox="0 0 390 420" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <line x1="0" y1="406" x2="390" y2="406" stroke="#F6F1E7" strokeWidth="8" opacity="0.75" />
      <g fill="#F6F1E7" stroke={INK} strokeWidth="6" strokeLinejoin="round">
        <rect x="52" y="128" width="58" height="278" rx="20" />
        <rect x="166" y="128" width="58" height="278" rx="20" />
        <g transform="rotate(24 330 406)">
          <rect x="290" y="150" width="58" height="256" rx="20" />
        </g>
      </g>
      <g stroke={INK} strokeWidth="3.5" opacity="0.28">
        <line x1="81" y1="160" x2="81" y2="384" />
        <line x1="195" y1="160" x2="195" y2="384" />
      </g>
      <g fill="#D7263D" stroke={INK} strokeWidth="5">
        <g transform="rotate(-32 90 60)">
          <rect x="10" y="48" width="160" height="26" rx="13" />
          <circle cx="24" cy="61" r="17" />
          <circle cx="156" cy="61" r="17" />
        </g>
        <g transform="rotate(26 300 52)">
          <rect x="222" y="39" width="160" height="26" rx="13" />
          <circle cx="236" cy="52" r="17" />
          <circle cx="368" cy="52" r="17" />
        </g>
      </g>
      <g stroke="#F6F1E7" strokeWidth="7" strokeLinecap="round" opacity="0.9">
        <line x1="138" y1="116" x2="128" y2="96" />
        <line x1="252" y1="116" x2="262" y2="96" />
        <line x1="195" y1="108" x2="195" y2="86" />
      </g>
    </svg>
  );
}

export function PitchSvg({ vertical, broken }) {
  if (vertical) {
    return (
      <svg className="pitch-svg" viewBox="0 0 220 570" preserveAspectRatio="none" aria-hidden="true">
        <rect width="220" height="570" fill="#DEC792" />
        <line x1="55" y1="0" x2="55" y2="570" stroke="#D4BA80" strokeWidth="1" />
        <line x1="110" y1="0" x2="110" y2="570" stroke="#D4BA80" strokeWidth="1" />
        <line x1="165" y1="0" x2="165" y2="570" stroke="#D4BA80" strokeWidth="1" />
        <line x1="22" y1="30" x2="198" y2="30" stroke="#FFFFFF" strokeWidth="2.2" />
        <line x1="14" y1="52" x2="206" y2="52" stroke="#FFFFFF" strokeWidth="2.6" />
        <line x1="36" y1="14" x2="36" y2="52" stroke="#FFFFFF" strokeWidth="2" />
        <line x1="184" y1="14" x2="184" y2="52" stroke="#FFFFFF" strokeWidth="2" />
        <line x1="96" y1="30" x2="124" y2="30" stroke={INK} strokeWidth="2.6" />
        <circle cx="98" cy="30" r="2.5" fill={INK} />
        <circle cx="110" cy="30" r="2.5" fill={INK} />
        <circle cx="122" cy="30" r="2.5" fill={INK} />
        <line x1="22" y1="540" x2="198" y2="540" stroke="#FFFFFF" strokeWidth="2.2" />
        <line x1="14" y1="518" x2="206" y2="518" stroke="#FFFFFF" strokeWidth="2.6" />
        <line x1="36" y1="518" x2="36" y2="556" stroke="#FFFFFF" strokeWidth="2" />
        <line x1="184" y1="518" x2="184" y2="556" stroke="#FFFFFF" strokeWidth="2" />
        {broken ? (
          <>
            <line x1="94" y1="538" x2="128" y2="544" stroke="#D7263D" strokeWidth="3.8" strokeLinecap="round" />
            <circle cx="96" cy="539" r="3" fill="#D7263D" />
            <circle cx="126" cy="543" r="3" fill="#D7263D" />
          </>
        ) : (
          <>
            <line x1="96" y1="540" x2="124" y2="540" stroke={INK} strokeWidth="2.6" />
            <circle cx="98" cy="540" r="2.5" fill={INK} />
            <circle cx="110" cy="540" r="2.5" fill={INK} />
            <circle cx="122" cy="540" r="2.5" fill={INK} />
          </>
        )}
      </svg>
    );
  }
  return (
    <svg className="pitch-svg" viewBox="0 0 360 104" preserveAspectRatio="none" aria-hidden="true">
      <rect width="360" height="104" fill="#DEC792" />
      <line x1="0" y1="26" x2="360" y2="26" stroke="#D4BA80" strokeWidth="1" />
      <line x1="0" y1="52" x2="360" y2="52" stroke="#D4BA80" strokeWidth="1" />
      <line x1="0" y1="78" x2="360" y2="78" stroke="#D4BA80" strokeWidth="1" />
      <line x1="24" y1="10" x2="24" y2="94" stroke="#FFFFFF" strokeWidth="2" />
      <line x1="40" y1="6" x2="40" y2="98" stroke="#FFFFFF" strokeWidth="2.4" />
      <line x1="12" y1="18" x2="40" y2="18" stroke="#FFFFFF" strokeWidth="1.8" />
      <line x1="12" y1="86" x2="40" y2="86" stroke="#FFFFFF" strokeWidth="1.8" />
      <line x1="24" y1="38" x2="24" y2="66" stroke={INK} strokeWidth="2.4" />
      <circle cx="24" cy="40" r="2.2" fill={INK} />
      <circle cx="24" cy="52" r="2.2" fill={INK} />
      <circle cx="24" cy="64" r="2.2" fill={INK} />
      <line x1="336" y1="10" x2="336" y2="94" stroke="#FFFFFF" strokeWidth="2" />
      <line x1="320" y1="6" x2="320" y2="98" stroke="#FFFFFF" strokeWidth="2.4" />
      <line x1="320" y1="18" x2="348" y2="18" stroke="#FFFFFF" strokeWidth="1.8" />
      <line x1="320" y1="86" x2="348" y2="86" stroke="#FFFFFF" strokeWidth="1.8" />
      {broken ? (
        <>
          <line x1="336" y1="36" x2="342" y2="68" stroke="#D7263D" strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="337" cy="40" r="2.6" fill="#D7263D" />
          <circle cx="341" cy="64" r="2.6" fill="#D7263D" />
        </>
      ) : (
        <>
          <line x1="336" y1="38" x2="336" y2="66" stroke={INK} strokeWidth="2.4" />
          <circle cx="336" cy="40" r="2.2" fill={INK} />
          <circle cx="336" cy="52" r="2.2" fill={INK} />
          <circle cx="336" cy="64" r="2.2" fill={INK} />
        </>
      )}
    </svg>
  );
}

export function CricketBat({ ratio, striker }) {
  const bladeLen = Math.round(34 + Math.max(0, Math.min(1, ratio)) * 78);
  const width = 36 + bladeLen + 8;
  const fill = striker ? "#DEC792" : "#E8D9B5";
  return (
    <svg viewBox={`0 0 ${width} 22`} width={width} height="20" aria-hidden="true">
      <rect x="2" y="8" width="24" height="6" rx="2.5" fill={INK} />
      <line x1="8" y1="8" x2="8" y2="14" stroke="#FFFFFF" strokeWidth="1" opacity="0.45" />
      <line x1="14" y1="8" x2="14" y2="14" stroke="#FFFFFF" strokeWidth="1" opacity="0.45" />
      <line x1="20" y1="8" x2="20" y2="14" stroke="#FFFFFF" strokeWidth="1" opacity="0.45" />
      <path d={`M26 8 L34 3 L${34 + bladeLen} 3 Q${38 + bladeLen} 3 ${38 + bladeLen} 7 L${38 + bladeLen} 15 Q${38 + bladeLen} 19 ${34 + bladeLen} 19 L34 19 L26 14 Z`} fill={fill} stroke={INK} strokeWidth="1.8" />
      <line x1="36" y1="11" x2={32 + bladeLen} y2="11" stroke={INK} strokeWidth="1" opacity="0.22" />
    </svg>
  );
}
