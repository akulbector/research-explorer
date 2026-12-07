"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PaperCard, react, shortAuthors, VoteMark, type CardState } from "@/components/paper-card";
import type { Paper } from "@/lib/types";

// Two panes need room, and keyboard use needs a mouse-and-keyboard screen.
const WIDE = "(min-width: 1100px) and (hover: hover) and (pointer: fine)";

export function useWide() {
  return useSyncExternalStore(
    (cb) => {
      const m = matchMedia(WIDE);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => matchMedia(WIDE).matches,
    () => false,
  );
}

type Props = {
  papers: Paper[];
  canAct: boolean;
  onRabbitHole: (p: Paper) => void;
  groupOf: (p: Paper) => string | undefined;
  hideYear?: boolean;
};

/**
 * List view on wide screens: titles on the left, the selected paper on the right.
 * Keys: ↑ ↓ or j k move, → upvotes, ← downvotes, r marks as read, Enter opens the paper.
 */
export function Reader({ papers, canAct, onRabbitHole, groupOf, hideYear }: Props) {
  const [sel, setSel] = useState(0);
  const [votes, setVotes] = useState<Map<string, CardState>>(new Map());
  const [err, setErr] = useState<string | null>(null);
  const rows = useRef<(HTMLButtonElement | null)[]>([]);
  const paper = papers[Math.min(sel, papers.length - 1)];

  const setVote = (key: string, v: CardState) => setVotes((m) => new Map(m).set(key, v));

  useEffect(() => {
    rows.current[sel]?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  useEffect(() => {
    async function vote(v: 1 | -1 | 0) {
      if (!canAct || !paper) return;
      const next = votes.get(paper.key) === v ? null : v;
      setErr(null);
      try {
        await react(paper, next);
        setVote(paper.key, next);
        if (next !== null) setSel((i) => Math.min(i + 1, papers.length - 1));
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector("dialog[open]")) return;
      const t = e.target as HTMLElement;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return;
      const k = e.key;
      if (k === "ArrowDown" || k === "j") setSel((i) => Math.min(i + 1, papers.length - 1));
      else if (k === "ArrowUp" || k === "k") setSel((i) => Math.max(i - 1, 0));
      else if (k === "ArrowRight") vote(1);
      else if (k === "ArrowLeft") vote(-1);
      else if (k === "r") vote(0);
      else if (k === "Enter" && !(t instanceof HTMLButtonElement || t instanceof HTMLAnchorElement)) window.open(paper.url, "_blank", "noreferrer");
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!paper) return null;

  return (
    <div className="reader">
      <ol className="reader-list">
        {papers.map((p, i) => {
          const g = groupOf(p);
          return (
            <li key={p.key}>
              <button
                ref={(el) => {
                  rows.current[i] = el;
                }}
                className={`reader-row${i === sel ? " active" : ""}${votes.get(p.key) === -1 ? " faded" : ""}`}
                onClick={() => setSel(i)}
                aria-current={i === sel}
              >
                <span className="reader-title">{p.title}</span>
                <span className="meta">
                  {p.category ? <span className={`chip cat${g ? ` g-${g}` : ""}`}>{p.category}</span> : null}
                  <span>{shortAuthors(p.authors)}</span>
                  <VoteMark state={votes.get(p.key) ?? null} />
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="reader-pane">
        <PaperCard
          // Remount when the vote changes from the keyboard, so the buttons show it.
          key={`${paper.key}:${votes.get(paper.key)}`}
          paper={paper}
          canAct={canAct}
          group={groupOf(paper)}
          onRabbitHole={onRabbitHole}
          hideYear={hideYear}
          expanded
          initialState={votes.get(paper.key) ?? null}
          onReacted={(v) => setVote(paper.key, v)}
        />
        {err ? <div className="error small">{err}</div> : null}
        <p className="reader-keys">
          <kbd>↑</kbd> <kbd>↓</kbd> move · <kbd>→</kbd> upvote · <kbd>←</kbd> downvote · <kbd>r</kbd> already read · <kbd>Enter</kbd> open
        </p>
      </div>
    </div>
  );
}
