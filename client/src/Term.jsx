import { useEffect, useId, useState } from "react";
import { GLOSSARY } from "./glossary.js";

export default function Term({ name }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const meaning = GLOSSARY[name];

  useEffect(() => {
    if (!open) return undefined;
    function onKey(event) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!meaning) return <span>{name}</span>;

  return (
    <span className="term">
      <button
        type="button"
        className="term-link"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(true)}
      >
        {name}
      </button>
      {open ? (
        <div className="glossary-backdrop" onClick={() => setOpen(false)}>
          <div
            className="glossary-sheet"
            id={id}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${id}-title`}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="glossary-kicker">Cricket term</div>
            <strong className="glossary-title" id={`${id}-title`}>
              {name}
            </strong>
            <p className="glossary-meaning">{meaning}</p>
            <button className="sheet-close" type="button" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
        </div>
      ) : null}
    </span>
  );
}
