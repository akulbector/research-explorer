"use client";

import { useEffect, useRef, useState } from "react";
import { PaperCard, react, type CardState } from "@/components/paper-card";
import type { Paper } from "@/lib/types";

// How far a card must be dragged, in pixels, to count as a vote.
const THRESHOLD = 110;

/** One paper at a time. Swipe right to upvote, left to downvote. Visitors can swipe to browse, but nothing is saved. */
export function SwipeDeck({
  papers,
  canAct,
  onRabbitHole,
  groupOf,
}: {
  papers: Paper[];
  canAct: boolean;
  onRabbitHole: (p: Paper) => void;
  groupOf?: (p: Paper) => string | undefined;
}) {
  const [index, setIndex] = useState(0);
  const [dx, setDx] = useState(0);
  const [leaving, setLeaving] = useState<0 | 1 | -1>(0);
  const [err, setErr] = useState<string | null>(null);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const paper = papers[index];

  useEffect(() => {
    // A new list starts from its first paper.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIndex(0);
  }, [papers]);

  async function vote(v: 1 | -1) {
    if (!paper || leaving) return;
    setErr(null);
    setLeaving(v);
    if (canAct) {
      try {
        await react(paper, v);
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      }
    }
    setTimeout(next, 180);
  }

  function next() {
    setLeaving(0);
    setDx(0);
    setIndex((i) => i + 1);
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === "ArrowRight") vote(1);
      if (e.key === "ArrowLeft") vote(-1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!paper)
    return (
      <div className="card">
        <p>You have seen every paper in this list.</p>
        <button className="btn" onClick={() => setIndex(0)}>
          Start over
        </button>
      </div>
    );

  const offset = leaving ? leaving * 600 : dx;
  const hint = offset > 40 ? "up" : offset < -40 ? "down" : null;

  return (
    <div className="deck">
      <p className="info">
        {index + 1} of {papers.length}. Swipe right or press → to upvote, swipe left or press ← to downvote.
        {canAct ? "" : " Sign in to save your votes."}
      </p>
      <div
        className="swipe"
        style={{
          transform: `translateX(${offset}px) rotate(${offset / 25}deg)`,
          transition: start.current ? "none" : "transform 0.18s ease-out",
        }}
        onPointerDown={(e) => {
          // Leave buttons and links clickable.
          if ((e.target as HTMLElement).closest("a, button")) return;
          start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (start.current?.id === e.pointerId) setDx(e.clientX - start.current.x);
        }}
        onPointerUp={(e) => {
          if (start.current?.id !== e.pointerId) return;
          start.current = null;
          if (dx > THRESHOLD) vote(1);
          else if (dx < -THRESHOLD) vote(-1);
          else setDx(0);
        }}
        onPointerCancel={() => {
          start.current = null;
          setDx(0);
        }}
      >
        {hint ? <div className={`swipe-label ${hint}`}>{hint === "up" ? "▲ Upvote" : "▼ Downvote"}</div> : null}
        <PaperCard key={paper.key} paper={paper} canAct={canAct} group={groupOf?.(paper)} swipe onRabbitHole={onRabbitHole} onReacted={(v: CardState) => v === 0 && next()} />
      </div>
      <div className="row deck-buttons">
        <button className="btn" onClick={() => vote(-1)} disabled={!canAct} title={canAct ? undefined : "Sign in to use this"}>
          ▼ Downvote
        </button>
        <button className="btn" onClick={() => next()}>
          Skip
        </button>
        <button className="btn" onClick={() => vote(1)} disabled={!canAct} title={canAct ? undefined : "Sign in to use this"}>
          ▲ Upvote
        </button>
      </div>
      {err ? <div className="error small">{err}</div> : null}
    </div>
  );
}
