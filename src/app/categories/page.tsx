"use client";

import { useCallback, useEffect, useState } from "react";
import type { Placement, Rated } from "@/lib/db";
import { useOwner } from "@/lib/owner";
import type { Category } from "@/lib/types";

type Draft = { id?: string; name: string; description: string; keywords: string; arxiv: string; openalex: string; enabled: boolean };

const empty: Draft = { name: "", description: "", keywords: "", arxiv: "", openalex: "", enabled: true };

function toDraft(c: Category): Draft {
  return { id: c.id, name: c.name, description: c.description, keywords: c.keywords.join(", "), arxiv: c.arxiv ?? "", openalex: c.openalex ?? "", enabled: c.enabled };
}

export default function Categories() {
  const [cats, setCats] = useState<Category[]>([]);
  const [examples, setExamples] = useState<Record<string, Rated[]>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(empty);
  const [error, setError] = useState<string | null>(null);
  const owner = useOwner() === true;
  const lock = owner ? undefined : "Sign in to use this";

  const refresh = useCallback(async () => {
    const [c, lib] = await Promise.all([fetch("/api/categories").then((r) => r.json()), fetch("/api/library").then((r) => r.json())]);
    setCats(c.categories ?? []);
    const pl = (lib.placements ?? {}) as Record<string, Placement>;
    const byCat: Record<string, Rated[]> = {};
    for (const r of (lib.rated ?? []) as Rated[]) {
      const cat = pl[r.key]?.category;
      if (cat && r.value > 0) (byCat[cat] ??= []).push(r);
    }
    setExamples(byCat);
  }, []);

  useEffect(() => {
    // Initial data load.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh().catch((e) => setError(String(e)));
  }, [refresh]);

  async function save(d: Draft, position?: number) {
    setError(null);
    const res = await fetch("/api/categories", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        category: {
          id: d.id,
          name: d.name,
          description: d.description,
          keywords: d.keywords.split(",").map((k) => k.trim()).filter(Boolean),
          arxiv: d.arxiv,
          openalex: d.openalex,
          enabled: d.enabled,
          position,
          openalexTopics: d.id ? cats.find((c) => c.id === d.id)?.openalexTopics : undefined,
        },
      }),
    });
    const body = await res.json();
    if (!res.ok) {
      setError(body.error);
      return false;
    }
    setEditing(null);
    await refresh();
    return true;
  }

  async function toggle(c: Category) {
    await save({ ...toDraft(c), enabled: !c.enabled }, c.position);
  }

  async function remove(c: Category) {
    if (!confirm(`Delete the category "${c.name}"? Papers placed in it become unplaced.`)) return;
    await fetch(`/api/categories?id=${encodeURIComponent(c.id)}`, { method: "DELETE" });
    await refresh();
  }

  const form = (onCancel: () => void, position?: number) => (
    <div className="card">
      <div className="field">
        <label>Name</label>
        <input type="text" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
      </div>
      <div className="field">
        <label>Description (used for ranking)</label>
        <textarea value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
      </div>
      <div className="field">
        <label>Keywords, separated by commas (used for ranking)</label>
        <input type="text" value={draft.keywords} onChange={(e) => setDraft({ ...draft, keywords: e.target.value })} />
      </div>
      <div className="field">
        <label>
          arXiv query, for New. Example: <code>cat:stat.ML AND abs:&quot;time series&quot;</code>. Leave empty if arXiv has little on this.
        </label>
        <input type="text" value={draft.arxiv} onChange={(e) => setDraft({ ...draft, arxiv: e.target.value })} />
      </div>
      <div className="field">
        <label>
          OpenAlex query, for all modes. Matched against titles and abstracts. Example: <code>&quot;resistance training&quot; OR hypertrophy</code>
        </label>
        <input type="text" value={draft.openalex} onChange={(e) => setDraft({ ...draft, openalex: e.target.value })} />
      </div>
      <div className="actions">
        <button className="btn primary" onClick={() => save(draft, position)}>
          Save
        </button>
        <button className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );

  return (
    <main>
      <h1>Categories</h1>
      <p className="muted">
        Each category defines what the feed pulls from arXiv and OpenAlex. Its description, keywords and example papers make up the taste
        profile that ranks results.
      </p>
      {error ? <div className="warn">{error}</div> : null}
      <div className="row" style={{ margin: "12px 0" }}>
        <button
          className="btn primary"
          disabled={!owner}
          title={lock}
          onClick={() => {
            setDraft(empty);
            setEditing("__new");
          }}
        >
          New category
        </button>
      </div>
      {editing === "__new" ? form(() => setEditing(null)) : null}
      {cats.map((c) =>
        editing === c.id ? (
          <div key={c.id}>{form(() => setEditing(null), c.position)}</div>
        ) : (
          <div key={c.id} className={`card${c.enabled ? "" : " done"}`}>
            <div className="row">
              <h3 className="grow">{c.name}</h3>
              <button className="btn small" onClick={() => toggle(c)} disabled={!owner} title={lock}>
                {c.enabled ? "Turn off" : "Turn on"}
              </button>
              <button
                className="btn small"
                disabled={!owner}
                title={lock}
                onClick={() => {
                  setDraft(toDraft(c));
                  setEditing(c.id);
                }}
              >
                Edit
              </button>
              <button className="btn small" onClick={() => remove(c)} disabled={!owner} title={lock}>
                Delete
              </button>
            </div>
            <p className="small">{c.description}</p>
            <div className="chips">
              {c.keywords.map((k) => (
                <span key={k} className="chip">
                  {k}
                </span>
              ))}
            </div>
            <div className="small muted">
              {c.arxiv ? <div>arXiv: <code>{c.arxiv}</code></div> : <div>No arXiv query</div>}
              {c.openalex ? <div>OpenAlex: <code>{c.openalex}</code></div> : null}
              {c.openalexTopics.length ? <div>OpenAlex topics: {c.openalexTopics.join(", ")}</div> : null}
            </div>
            {examples[c.id]?.length ? (
              <div className="small" style={{ marginTop: 6 }}>
                <span className="muted">Examples: </span>
                {examples[c.id].map((r, i) => (
                  <span key={r.key}>
                    {i ? "; " : ""}
                    <a href={r.url} target="_blank" rel="noreferrer">
                      {r.title}
                    </a>
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ),
      )}
    </main>
  );
}
