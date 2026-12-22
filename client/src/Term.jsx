import { useId, useState } from "react";

const MEANINGS = {
  Powerplay: "The first six overs, when only two fielders may stand outside the inner circle.",
  "Middle overs": "Overs 7 to 15.",
  "Death overs": "The last five overs.",
  Maiden: "An over from which the bowler conceded no runs.",
  "Not out": "The batter is still in.",
  Spell: "The overs one bowler has bowled in this innings.",
  Partnership: "Runs scored while these two batters have been in together.",
  Extras: "Runs not scored off the bat: wides, no-balls, byes and leg byes.",
  "At the crease": "The two batters currently in.",
  "The chase": "The second innings, batting towards the target.",
  "Fall of wickets": "The score when each wicket fell.",
};

export default function Term({ name }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const meaning = MEANINGS[name];
  if (!meaning) return <span>{name}</span>;
  return (
    <span className="term">
      <button
        type="button"
        className="term-button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
      >
        {name}
      </button>
      {open ? (
        <span className="term-meaning" id={id}>
          {meaning}
        </span>
      ) : null}
    </span>
  );
}
