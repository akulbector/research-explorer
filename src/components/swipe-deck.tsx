"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
  startIndex = 0,
  onIndex,
}: {
  papers: Paper[];
  /** The card to show first when a list arrives. */
  startIndex?: number;
  /** Reports the current card, so the feed can return to it. */
  onIndex?: (i: number) => void;
  canAct: boolean;
  onRabbitHole: (p: Paper) => void;
  groupOf?: (p: Paper) => string | undefined;
}) {
  const [index, setIndex] = useState(0);
  const [dx, setDx] = useState(0);
  const [leaving, setLeaving] = useState<0 | 1 | -1>(0);
  const [err, setErr] = useState<string | null>(null);
  const start = useRef<{ x: number; y: number; id: number; captured: boolean } | null>(null);
  const deck = useRef<HTMLDivElement>(null);
  const paper = papers[index];

  // The card fills the screen below the controls.
  useLayoutEffect(() => {
    function fit() {
      const el = deck.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      el.style.setProperty("--deck-h", `${Math.max(360, window.innerHeight - top - 10)}px`);
    }
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  });

  const startRef = useRef(startIndex);
  startRef.current = startIndex;
  useEffect(() => {
    // A new list starts from its first paper, or from the card the feed returns to.
    setIndex(startRef.current);
  }, [papers]);
  useEffect(() => {
    onIndex?.(index);
  }, [index, onIndex]);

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
      if (document.querySelector("dialog[open]")) return;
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
    <div className="deck" ref={deck}>
      <div
        className="swipe"
        style={{
          transform: `translateX(${offset}px) rotate(${offset / 25}deg)`,
          transition: start.current ? "none" : "transform 0.18s ease-out",
        }}
        onPointerDown={(e) => {
          // Leave buttons, links and the abstract sheet alone.
          if ((e.target as HTMLElement).closest("a, button, dialog")) return;
          start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, captured: false };
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (s?.id !== e.pointerId) return;
          const d = e.clientX - s.x;
          // Capture only once the finger has moved, so a tap still reaches the abstract.
          if (!s.captured && Math.abs(d) > 6) {
            s.captured = true;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {}
          }
          if (s.captured) setDx(d);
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
        {hint ? <div className={`swipe-label ${hint}`}>{hint === "up" ? "▲" : "▼"}</div> : null}
        <PaperCard
          key={paper.key}
          paper={paper}
          canAct={canAct}
          group={groupOf?.(paper)}
          swipe
          onRabbitHole={onRabbitHole}
          onReacted={(v: CardState) => v === 0 && next()}
          onSkip={next}
          position={`${index + 1}/${papers.length}`}
        />
      </div>
      {err ? <div className="error small">{err}</div> : null}
    </div>
  );
}
