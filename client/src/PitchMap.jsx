import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api.js";
import { formatBallLabel } from "./overLabel.js";
import {
  LENGTH_LABEL,
  LENGTH_ZONES,
  LINE_LABEL,
  LINE_ZONES,
  lengthFromY,
  lineFromX,
  pitchNote,
} from "./pitchMap.js";

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

export function PitchDots({ balls, tagsByIndex, vertical }) {
  const dots = (balls || [])
    .map((ball, index) => {
      const tag = tagsByIndex?.[ball.deliveryIndex ?? ball._deliveryIndex];
      if (!tag) return null;
      return { tag, index, latest: index === balls.length - 1 };
    })
    .filter(Boolean);
  if (!dots.length) return null;
  return (
    <div className={`pitch-dots${vertical ? " is-vertical" : ""}`} aria-hidden="true">
      {dots.map(({ tag, index, latest }) => {
        const left = vertical ? `${tag.x * 100}%` : `${(1 - tag.y) * 100}%`;
        const top = vertical ? `${(1 - tag.y) * 100}%` : `${tag.x * 100}%`;
        return (
          <span
            key={`${tag.deliveryIndex}-${index}`}
            className={`pitch-dot${latest ? " is-latest" : ""}`}
            style={{ left, top }}
          />
        );
      })}
    </div>
  );
}

export default function AdminPitchMap({ feed, tagsByIndex, onClose, onSaved }) {
  const overs = useMemo(() => {
    const groups = [];
    for (const ball of feed) {
      const key = `${ball.delivery.innings}-${ball.delivery.overNo}`;
      let group = groups.find((item) => item.key === key);
      if (!group) {
        group = {
          key,
          innings: ball.delivery.innings,
          overNo: ball.delivery.overNo,
          balls: [],
        };
        groups.push(group);
      }
      group.balls.push(ball);
    }
    return groups;
  }, [feed]);

  const [overKey, setOverKey] = useState(overs.at(-1)?.key || "");
  const selectedOver = overs.find((item) => item.key === overKey) || overs.at(-1) || null;
  const [deliveryIndex, setDeliveryIndex] = useState(selectedOver?.balls.at(-1)?.deliveryIndex ?? null);
  const selected = feed.find((ball) => ball.deliveryIndex === deliveryIndex) || selectedOver?.balls.at(-1) || null;
  const existing = selected ? tagsByIndex[selected.deliveryIndex] : null;
  const [draft, setDraft] = useState(
    existing
      ? { x: existing.x, y: existing.y, lengthZone: existing.lengthZone, lineZone: existing.lineZone }
      : null
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const panelRef = useRef(null);

  useEffect(() => {
    const focusable = panelRef.current?.querySelector("button, select, input");
    focusable?.focus();
    function onKey(event) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function pickOver(key) {
    setOverKey(key);
    const group = overs.find((item) => item.key === key);
    const last = group?.balls.at(-1);
    setDeliveryIndex(last?.deliveryIndex ?? null);
    const tag = last ? tagsByIndex[last.deliveryIndex] : null;
    setDraft(tag ? { x: tag.x, y: tag.y, lengthZone: tag.lengthZone, lineZone: tag.lineZone } : null);
    setError("");
  }

  function pickBall(ball) {
    setDeliveryIndex(ball.deliveryIndex);
    const tag = tagsByIndex[ball.deliveryIndex];
    setDraft(tag ? { x: tag.x, y: tag.y, lengthZone: tag.lengthZone, lineZone: tag.lineZone } : null);
    setError("");
  }

  function place(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = clamp01((event.clientX - rect.left) / rect.width);
    const y = clamp01(1 - (event.clientY - rect.top) / rect.height);
    setDraft({
      x,
      y,
      lengthZone: lengthFromY(y),
      lineZone: lineFromX(x),
    });
  }

  async function save() {
    if (!selected || !draft) return;
    setBusy(true);
    setError("");
    try {
      const result = await api(`/api/matches/demo/pitch-tags/${selected.deliveryIndex}`, {
        method: "PUT",
        body: JSON.stringify({
          x: draft.x,
          y: draft.y,
          length_zone: draft.lengthZone,
          line_zone: draft.lineZone,
        }),
      });
      onSaved(result.tag);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    if (!selected) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/matches/demo/pitch-tags/${selected.deliveryIndex}`, { method: "DELETE" });
      setDraft(null);
      onSaved(null, selected.deliveryIndex);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label="Admin pitch map" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="sheet-panel pitch-map-panel" ref={panelRef} tabIndex={-1}>
        <div className="sheet-head">
          <div>
            <h2 className="sheet-title">Pitch map</h2>
            <div className="sheet-sub">Tag where a ball pitched. Untagged balls stay unrecorded.</div>
          </div>
          <button className="sheet-close" type="button" onClick={onClose}>
            Close
          </button>
        </div>

        <label className="pitch-map-label" htmlFor="pitch-over">
          Over
        </label>
        <select id="pitch-over" className="pitch-map-select" value={selectedOver?.key || ""} onChange={(event) => pickOver(event.target.value)}>
          {overs.map((over) => (
            <option key={over.key} value={over.key}>
              Innings {over.innings} · Over {over.overNo + 1}
            </option>
          ))}
        </select>

        <div className="pitch-map-balls" role="list">
          {(selectedOver?.balls || []).map((ball) => (
            <button
              key={ball.seq}
              type="button"
              className={`speed-btn${selected?.deliveryIndex === ball.deliveryIndex ? " is-active" : ""}`}
              onClick={() => pickBall(ball)}
            >
              {formatBallLabel(ball.delivery)}
              {tagsByIndex[ball.deliveryIndex] ? " · tagged" : ""}
            </button>
          ))}
        </div>

        <div
          className="pitch-mat"
          role="application"
          aria-label="22-yard pitch. Tap where the ball pitched."
          onClick={place}
        >
          <span className="pitch-mat-end">Bowler</span>
          <span className="pitch-mat-end is-striker">Striker</span>
          {draft ? <span className="pitch-dot is-latest" style={{ left: `${draft.x * 100}%`, top: `${(1 - draft.y) * 100}%` }} /> : null}
        </div>
        <p className="pitch-map-note">{draft ? pitchNote({ lengthZone: draft.lengthZone, lineZone: draft.lineZone }) : "Tap the pitch to place the ball. Untagged balls show pitching not recorded."}</p>

        <div className="pitch-map-zones">
          <label>
            Length
            <select
              value={draft?.lengthZone || ""}
              onChange={(event) => setDraft((prev) => (prev ? { ...prev, lengthZone: event.target.value } : prev))}
              disabled={!draft}
            >
              {LENGTH_ZONES.map((zone) => (
                <option key={zone} value={zone}>
                  {LENGTH_LABEL[zone]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Line
            <select
              value={draft?.lineZone || ""}
              onChange={(event) => setDraft((prev) => (prev ? { ...prev, lineZone: event.target.value } : prev))}
              disabled={!draft}
            >
              {LINE_ZONES.map((zone) => (
                <option key={zone} value={zone}>
                  {LINE_LABEL[zone]}
                </option>
              ))}
            </select>
          </label>
        </div>

        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="pitch-map-actions">
          <button className="login-submit" type="button" onClick={save} disabled={!draft || busy}>
            {busy ? "Saving" : "Save tag"}
          </button>
          <button className="sheet-close" type="button" onClick={clear} disabled={!existing || busy}>
            Clear tag
          </button>
        </div>
      </div>
    </div>
  );
}
