"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { Paper } from "@/lib/types";

export type CardState = 1 | -1 | 0 | null;

export async function react(paper: Paper, value: CardState) {
  const res = await fetch("/api/react", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ paper, value }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Could not save");
}

/** "Smith et al.", "Smith and Jones" or "Smith". */
export function shortAuthors(authors: string[] = []) {
  const surname = (name: string) => name.trim().split(/\s+/).pop() ?? name;
  return authors.length > 2
    ? `${surname(authors[0])} et al.`
    : authors.length === 2
      ? `${surname(authors[0])} and ${surname(authors[1])}`
      : (authors[0] ?? "");
}

/** Small mark for a paper's reaction, shown where the vote buttons are out of sight. */
export function VoteMark({ state }: { state: CardState }) {
  if (state === 1) return <span className="vote-mark good" title="Upvoted">▲</span>;
  if (state === -1) return <span className="vote-mark bad" title="Downvoted">▼</span>;
  if (state === 0) return <span className="vote-mark good" title="Already read">✓ Read</span>;
  return null;
}

function fmt(n: number) {
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(Math.round(n));
}

type CardProps = {
  paper: Paper;
  canAct: boolean;
  onRabbitHole?: (p: Paper) => void;
  /** Swipe view: votes come from swiping, so the vote buttons are left out and the abstract is shown in full. */
  swipe?: boolean;
  /** Group id of the paper's category, for the chip colour. */
  group?: string;
  /** Called after a reaction is saved. */
  onReacted?: (v: CardState) => void;
  /** Swipe view: skip handler, and the card's place in the list, such as "3/80". */
  onSkip?: () => void;
  position?: string;
  /** Swipe view: vote handler for the buttons shown with a mouse, where swiping is awkward. */
  onVote?: (v: 1 | -1) => void;
  /** List view: always show the whole card (the reading pane on wide screens). */
  expanded?: boolean;
  /** Reaction already saved for this paper. */
  initialState?: CardState;
  /** Leave out the year, as in New, where every paper is from this week. */
  hideYear?: boolean;
};

export function PaperCard({ paper, onRabbitHole, canAct, swipe, onReacted, group, onSkip, position, hideYear, onVote, expanded, initialState }: CardProps) {
  const [state, setState] = useState<CardState>(initialState ?? null);
  const [opened, setOpen] = useState(false);
  const open = expanded || opened;
  const [perYear, setPerYear] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Swipe view: the abstract is cut to the space left on screen, and the full text opens in a sheet.
  const box = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const [clipped, setClipped] = useState(false);

  useLayoutEffect(() => {
    const el = box.current;
    if (!swipe || !el) return;
    const check = () => setClipped(el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [swipe, paper.abstract]);

  async function act(v: CardState) {
    const next = state === v ? null : v;
    setErr(null);
    try {
      await react(paper, next);
      setState(next);
      onReacted?.(next);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  const authors = paper.authors ?? [];
  const authorText = shortAuthors(authors);
  const done = !swipe && !expanded && (state === -1 || state === 0);
  const lock = canAct ? undefined : "Sign in to use this";

  return (
    <article
      className={`card${done ? " done" : ""}${swipe ? " fit" : ` list${open ? " open" : ""}`}`}
      onClick={(e) => {
        // List view: a click anywhere but a link or button opens or closes the card (on desktop, closed
        // cards show only the title and meta line). Selecting text does not count as a click.
        if (swipe || expanded || (e.target as HTMLElement).closest("a, button, dialog") || window.getSelection()?.toString()) return;
        setOpen(!open);
      }}
    >
      <h3>
        <a href={paper.url} target="_blank" rel="noreferrer">
          {paper.title}
        </a>
      </h3>
      <div className="meta">
        {paper.category ? <span className={`chip cat${group ? ` g-${group}` : ""}`}>{paper.category}</span> : null}
        <span>
          {/* The authors link to the PDF, to save room. */}
          {paper.pdfUrl ? (
            <a className="pdf-link" href={paper.pdfUrl} target="_blank" rel="noreferrer" title={`${authors.join(", ")}\nOpen the PDF`}>
              {authorText || "PDF"}
            </a>
          ) : (
            <span title={authors.join(", ")}>{authorText}</span>
          )}
          {!hideYear && paper.year ? `${authorText || paper.pdfUrl ? " · " : ""}${paper.year}` : null}
        </span>
        {paper.citations !== undefined ? (
          paper.citationsPerYear !== undefined && paper.citations ? (
            <button className="chip toggle" onClick={() => setPerYear(!perYear)} title="Show total or citations per year">
              {perYear ? `${fmt(paper.citationsPerYear)} citations/yr` : `${fmt(paper.citations)} citations`}
            </button>
          ) : (
            <span className="chip">{fmt(paper.citations)} citations</span>
          )
        ) : null}
        {paper.hf ? <span className="chip">Hugging Face ▲{paper.hf}</span> : null}
        {paper.bsky ? <span className="chip">Bluesky {fmt(paper.bsky)}</span> : null}
        {swipe || expanded ? null : <VoteMark state={state} />}
      </div>
      {paper.similarTo ? (
        <div className="note one-line" title={paper.similarTo}>
          Similar to “{paper.similarTo}”
        </div>
      ) : null}
      {paper.note ? <div className="note">{paper.note}</div> : null}
      {swipe ? (
        <div ref={box} className={`abstract-box${clipped ? " clipped" : ""}`} onClick={() => clipped && sheet.current?.showModal()}>
          {paper.abstract ? <p className="abstract">{paper.abstract}</p> : null}
          {clipped ? (
            <button className="btn small more" onClick={() => sheet.current?.showModal()}>
              More
            </button>
          ) : null}
        </div>
      ) : paper.abstract ? (
        <p className={`abstract${open ? "" : " clamp"}`}>
          {paper.abstract}
        </p>
      ) : null}
      {swipe ? (
        <dialog ref={sheet} className="sheet" onClick={(e) => e.target === e.currentTarget && sheet.current?.close()}>
          <div className="sheet-head">
            <h3>{paper.title}</h3>
            <button className="btn small icon" onClick={() => sheet.current?.close()} aria-label="Close">
              ✕
            </button>
          </div>
          <p className="abstract">{paper.abstract}</p>
        </dialog>
      ) : null}
      <div className="actions">
        {swipe ? (
          onVote ? (
            <>
              <button className="btn small icon mouse-only" onClick={() => onVote(1)} aria-label="Upvote" title="Upvote (→)">
                ▲
              </button>
              <button className="btn small icon mouse-only" onClick={() => onVote(-1)} aria-label="Downvote" title="Downvote (←)">
                ▼
              </button>
            </>
          ) : null
        ) : (
          <>
            <button
              className={`btn small icon${state === 1 ? " on-good" : ""}`}
              onClick={() => act(1)}
              disabled={!canAct}
              aria-label="Upvote"
              aria-pressed={state === 1}
              title={lock ?? "Upvote"}
            >
              ▲
            </button>
            <button
              className={`btn small icon${state === -1 ? " on-bad" : ""}`}
              onClick={() => act(-1)}
              disabled={!canAct}
              aria-label="Downvote"
              aria-pressed={state === -1}
              title={lock ?? "Downvote"}
            >
              ▼
            </button>
          </>
        )}
        <button
          className={`btn small${state === 0 ? " on-good" : ""}`}
          onClick={() => act(0)}
          disabled={!canAct}
          aria-pressed={state === 0}
          title={lock ?? "Counts as an upvote and hides the paper from feeds"}
        >
          Already read
        </button>
        {onRabbitHole ? (
          <button
            className="btn small"
            disabled={!canAct}
            title={lock ?? "Upvote and open its references and citations"}
            onClick={async () => {
              if (state !== 1) await act(1);
              onRabbitHole(paper);
            }}
          >
            Follow citations
          </button>
        ) : null}
        {onSkip ? (
          <button className="btn small end" onClick={onSkip} title="Swipe or press → to upvote, ← to downvote">
            Skip · {position}
          </button>
        ) : null}
      </div>
      {err ? <div className="error small">{err}</div> : null}
    </article>
  );
}
