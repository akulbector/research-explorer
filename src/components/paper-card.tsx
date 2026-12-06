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

export function PaperCard({ paper, onRabbitHole, canAct }: { paper: Paper; onRabbitHole?: (p: Paper) => void; canAct: boolean }) {
  const [state, setState] = useState<CardState>(null);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function act(v: CardState) {
    const next = state === v ? null : v;
    setErr(null);
    try {
      await react(paper, next);
      setState(next);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  const authors = paper.authors ?? [];
  const authorText = authors.length > 4 ? `${authors.slice(0, 3).join(", ")} et al.` : authors.join(", ");
  const done = state === -1 || state === 0;

  return (
    <article className={`card${done ? " done" : ""}`}>
      <h3>
        <a href={paper.url} target="_blank" rel="noreferrer">
          {paper.title}
        </a>
      </h3>
      <div className="meta">
        {[authorText, paper.year, paper.venue].filter(Boolean).join(" · ")}
        {paper.pdfUrl ? (
          <>
            {" · "}
            <a href={paper.pdfUrl} target="_blank" rel="noreferrer">
              PDF
            </a>
          </>
        ) : null}
      </div>
      <div className="chips">
        {paper.category ? <span className="chip cat">{paper.category}</span> : null}
        {paper.citations !== undefined ? <span className="chip">{fmt(paper.citations)} citations</span> : null}
        {paper.citationsPerYear !== undefined && paper.citations ? <span className="chip">{fmt(paper.citationsPerYear)} per year</span> : null}
        {paper.hf ? <span className="chip">Hugging Face ▲{paper.hf}</span> : null}
        {paper.bsky ? <span className="chip">Bluesky {fmt(paper.bsky)}</span> : null}
      </div>
      {paper.similarTo ? <div className="note">Similar to “{paper.similarTo}”</div> : null}
      {paper.note ? <div className="note">{paper.note}</div> : null}
      {paper.abstract ? (
        <p className={`abstract${open ? "" : " clamp"}`} onClick={() => setOpen(!open)}>
          {paper.abstract}
        </p>
      ) : null}
      <div className="actions">
        <button className={`btn small${state === 1 ? " on-good" : ""}`} onClick={() => act(1)} disabled={!canAct} title={canAct ? undefined : "Sign in to use this"}>
          {state === 1 ? "Liked" : "Like"}
        </button>
        <button className={`btn small${state === -1 ? " on-bad" : ""}`} onClick={() => act(-1)} disabled={!canAct} title={canAct ? undefined : "Sign in to use this"}>
          {state === -1 ? "Marked not interested" : "Not interested"}
        </button>
        <button className={`btn small${state === 0 ? " on-good" : ""}`} onClick={() => act(0)} disabled={!canAct} title={canAct ? undefined : "Sign in to use this"}>
          {state === 0 ? "Hidden" : "Already read"}
        </button>
        {onRabbitHole ? (
          <button
            className="btn small"
            disabled={!canAct}
            title={canAct ? undefined : "Sign in to use this"}
            onClick={async () => {
              if (state !== 1) await act(1);
              onRabbitHole(paper);
            }}
          >
            Like and follow citations
          </button>
        ) : null}
      </div>
      {err ? <div className="error small">{err}</div> : null}
    </article>
  );
}
