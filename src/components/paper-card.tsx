"use client";

import { useState } from "react";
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
};

export function PaperCard({ paper, onRabbitHole, canAct, swipe, onReacted, group }: CardProps) {
  const [state, setState] = useState<CardState>(null);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);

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
  const surname = (name: string) => name.trim().split(/\s+/).pop() ?? name;
  const authorText =
    authors.length > 2 ? `${surname(authors[0])} et al.` : authors.length === 2 ? `${surname(authors[0])} and ${surname(authors[1])}` : (authors[0] ?? "");
  const done = !swipe && (state === -1 || state === 0);
  const lock = canAct ? undefined : "Sign in to use this";

  return (
    <article className={`card${done ? " done" : ""}`}>
      <h3>
        <a href={paper.url} target="_blank" rel="noreferrer">
          {paper.title}
        </a>
      </h3>
      <div className="meta">
        {paper.category ? <span className={`chip cat${group ? ` g-${group}` : ""}`}>{paper.category}</span> : null}
        <span title={authors.join(", ")}>
          {[authorText, paper.year, paper.venue?.replace(/^arXiv /, "")].filter(Boolean).join(" · ")}
          {paper.pdfUrl ? (
            <>
              {" · "}
              <a href={paper.pdfUrl} target="_blank" rel="noreferrer">
                PDF
              </a>
            </>
          ) : null}
        </span>
        {paper.citations !== undefined ? <span className="chip">{fmt(paper.citations)} citations</span> : null}
        {paper.citationsPerYear !== undefined && paper.citations ? <span className="chip">{fmt(paper.citationsPerYear)} per year</span> : null}
        {paper.hf ? <span className="chip">Hugging Face ▲{paper.hf}</span> : null}
        {paper.bsky ? <span className="chip">Bluesky {fmt(paper.bsky)}</span> : null}
      </div>
      {paper.similarTo ? (
        <div className="note one-line" title={paper.similarTo}>
          Similar to “{paper.similarTo}”
        </div>
      ) : null}
      {paper.note ? <div className="note">{paper.note}</div> : null}
      {paper.abstract ? (
        <p className={`abstract${open || swipe ? "" : " clamp"}`} onClick={() => setOpen(!open)}>
          {paper.abstract}
        </p>
      ) : null}
      <div className="actions">
        {swipe ? null : (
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
        <button className={`btn small${state === 0 ? " on-good" : ""}`} onClick={() => act(0)} disabled={!canAct} title={lock}>
          {state === 0 ? "Hidden" : "Already read"}
        </button>
        {onRabbitHole ? (
          <button
            className="btn small"
            disabled={!canAct}
            title={lock}
            onClick={async () => {
              if (state !== 1) await act(1);
              onRabbitHole(paper);
            }}
          >
            Upvote and follow citations
          </button>
        ) : null}
      </div>
      {err ? <div className="error small">{err}</div> : null}
    </article>
  );
}
