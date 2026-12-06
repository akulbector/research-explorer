"use client";

import { useCallback, useEffect, useState } from "react";
import type { Placement, Rated } from "@/lib/db";
import type { StoredSuggestion, TopicSuggestion, AgentRun } from "@/lib/suggest";
import type { Category } from "@/lib/types";

type AddResult = { input: string; ok: boolean; title?: string; category?: string | null; why?: string | null; error?: string };

async function extractPdf(file: File) {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
  const meta = (await pdf.getMetadata().catch(() => null)) as { info?: { Title?: string } } | null;
  let text = "";
  let title = "";
  for (let n = 1; n <= Math.min(pdf.numPages, 3); n++) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    const items = content.items.filter((i): i is typeof i & { str: string; transform: number[]; height: number } => "str" in i);
    text += items.map((i) => i.str).join(" ") + "\n";
    if (n === 1) {
      // The title is usually the largest horizontal text on the first page.
      const horizontal = items.filter((i) => i.str.trim() && Math.abs(i.transform[1]) < 0.01);
      const size = (i: { height: number; transform: number[] }) => i.height || Math.abs(i.transform[3]);
      const max = Math.max(0, ...horizontal.map(size));
      title = horizontal
        .filter((i) => size(i) >= max * 0.95)
        .map((i) => i.str)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 300);
    }
  }
  const arxiv = text.match(/arXiv:\s*(\d{4}\.\d{4,5})/i)?.[1];
  const doi = text.match(/\b(10\.\d{4,9}\/[^\s"<>]+)/)?.[1]?.replace(/[.,;)]+$/, "");
  return { title, metaTitle: meta?.info?.Title, arxiv, doi, text: text.slice(0, 6000), filename: file.name };
}

export default function Library() {
  const [rated, setRated] = useState<Rated[]>([]);
  const [placements, setPlacements] = useState<Record<string, Placement>>({});
  const [cats, setCats] = useState<Category[]>([]);
  const [links, setLinks] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [results, setResults] = useState<AddResult[]>([]);
  const [over, setOver] = useState(false);
  const [suggestions, setSuggestions] = useState<StoredSuggestion[]>([]);
  const [last, setLast] = useState<AgentRun | null>(null);
  const [topics, setTopics] = useState<TopicSuggestion[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [lib, cat, sug] = await Promise.all([
      fetch("/api/library").then((r) => r.json()),
      fetch("/api/categories").then((r) => r.json()),
      fetch("/api/suggest").then((r) => r.json()),
    ]);
    setRated(lib.rated ?? []);
    setPlacements(lib.placements ?? {});
    setCats(cat.categories ?? []);
    setSuggestions(sug.open ?? []);
    setLast(sug.last ?? null);
  }, []);

  useEffect(() => {
    // Initial data load.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh().catch((e) => setError(String(e)));
  }, [refresh]);

  async function addLinks() {
    const list = links.split(/\n+/).map((s) => s.trim()).filter(Boolean);
    if (!list.length) return;
    setBusy(`Looking up ${list.length} link${list.length > 1 ? "s" : ""}…`);
    try {
      const res = await fetch("/api/library", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ links: list }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      setResults(body.results);
      setLinks("");
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function addPdfs(files: FileList | File[]) {
    const out: AddResult[] = [];
    for (const f of Array.from(files).filter((f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"))) {
      setBusy(`Reading ${f.name}…`);
      try {
        const pdf = await extractPdf(f);
        const res = await fetch("/api/library", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pdf }) });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error);
        out.push(...body.results);
      } catch (e) {
        out.push({ input: f.name, ok: false, error: e instanceof Error ? e.message : String(e) });
      }
    }
    setResults(out);
    setBusy(null);
    await refresh();
  }

  async function remove(key: string) {
    await fetch(`/api/library?key=${encodeURIComponent(key)}`, { method: "DELETE" });
    await refresh();
  }

  async function place(key: string, category: string | null) {
    await fetch("/api/library", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ key, category }) });
    await refresh();
  }

  async function decide(id: number, action: "apply" | "dismiss") {
    const res = await fetch("/api/suggest", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, action }) });
    if (!res.ok) setError((await res.json()).error);
    await refresh();
  }

  async function loadTopics() {
    setBusy("Looking up the OpenAlex topics of your liked papers…");
    try {
      const res = await fetch("/api/topics");
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      setTopics(body.topics);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function addTopic(t: TopicSuggestion) {
    await fetch("/api/topics", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(t) });
    setTopics((ts) => ts?.filter((x) => x.topicId !== t.topicId) ?? null);
    await refresh();
  }

  const catName = new Map(cats.map((c) => [c.id, c.name]));
  const selfAdded = rated.filter((r) => r.value > 0 && r.via !== "feed");
  const likedFeed = rated.filter((r) => r.value > 0 && r.via === "feed");
  const disliked = rated.filter((r) => r.value < 0);
  const hidden = rated.filter((r) => r.value === 0);

  return (
    <main>
      <h1>Library</h1>
      <p className="muted">
        Add papers you liked. Each one becomes an example of the category it fits best, or, if none fits, the basis for a suggested new
        category. Your likes and dislikes also shape the ranking in every feed mode.
      </p>

      <h2>Add papers</h2>
      <textarea
        value={links}
        onChange={(e) => setLinks(e.target.value)}
        placeholder={"One per line: arXiv, DOI, Semantic Scholar, OpenAlex, PubMed or bioRxiv links, any web page, or a paper title"}
      />
      <div className="row" style={{ margin: "8px 0 12px" }}>
        <button className="btn primary" onClick={addLinks} disabled={!!busy || !links.trim()}>
          Add links
        </button>
      </div>
      <label
        className={`drop${over ? " over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          addPdfs(e.dataTransfer.files);
        }}
      >
        Drop PDFs here or tap to choose. The PDF is read in your browser; only its title, identifiers and first pages of text are sent.
        <input type="file" accept="application/pdf" multiple hidden onChange={(e) => e.target.files && addPdfs(e.target.files)} />
      </label>
      {busy ? <p className="info">{busy}</p> : null}
      {error ? <div className="warn">{error}</div> : null}
      {results.length ? (
        <div className="card">
          {results.map((r, i) => (
            <div key={i} className="list-item small">
              {r.ok ? (
                <>
                  Added <b>{r.title}</b>
                  {r.category ? <> to <span className="chip cat">{r.category}</span></> : <> with no category. {r.why}</>}
                </>
              ) : (
                <span className="error">
                  {r.input}: {r.error}
                </span>
              )}
            </div>
          ))}
        </div>
      ) : null}

      <h2>Suggestions</h2>
      <p className="muted small">
        {last
          ? `A scheduled Claude task last reviewed your library on ${new Date(last.at).toLocaleString()}${last.placed ? ` and placed ${last.placed} papers` : ""}.${last.summary ? ` ${last.summary}` : ""}`
          : "No scheduled Claude review has run yet. Until one does, suggestions come from OpenAlex topics."}
      </p>
      {suggestions.length === 0 ? <p className="muted small">No open suggestions.</p> : null}
      {suggestions.map((s) => (
        <div key={s.id} className="card">
          {s.kind === "new" ? (
            <>
              <h3>New category: {s.payload.name}</h3>
              <p className="small">{s.payload.description}</p>
              <p className="note">{s.payload.why}</p>
              {s.payload.liked_examples?.length ? <p className="small muted">Examples: {s.payload.liked_examples.join("; ")}</p> : null}
              <p className="small muted">
                {s.payload.arxiv_query ? <>arXiv: <code>{s.payload.arxiv_query}</code> </> : null}
                {s.payload.openalex_query ? <>OpenAlex: <code>{s.payload.openalex_query}</code></> : null}
                {s.payload.topic_id ? <>OpenAlex topic {s.payload.topic_id}</> : null}
              </p>
            </>
          ) : (
            <>
              <h3>Change {catName.get(s.payload.category_id) ?? s.payload.category_id}</h3>
              <p className="note">{s.payload.why}</p>
              <ul className="small">
                {s.payload.add_keywords.length ? <li>Add keywords: {s.payload.add_keywords.join(", ")}</li> : null}
                {s.payload.remove_keywords.length ? <li>Remove keywords: {s.payload.remove_keywords.join(", ")}</li> : null}
                {s.payload.new_description ? <li>Description: {s.payload.new_description}</li> : null}
                {s.payload.new_arxiv_query ? <li>arXiv query: <code>{s.payload.new_arxiv_query}</code></li> : null}
                {s.payload.new_openalex_query ? <li>OpenAlex query: <code>{s.payload.new_openalex_query}</code></li> : null}
              </ul>
            </>
          )}
          <div className="actions">
            <button className="btn small primary" onClick={() => decide(s.id, "apply")}>
              Accept
            </button>
            <button className="btn small" onClick={() => decide(s.id, "dismiss")}>
              Dismiss
            </button>
          </div>
        </div>
      ))}
      <details style={{ marginTop: 10 }} onToggle={(e) => (e.currentTarget.open && topics === null ? loadTopics() : undefined)}>
        <summary>OpenAlex topics in your liked papers that no category covers</summary>
        {topics === null ? null : topics.length === 0 ? (
          <p className="muted small">None found.</p>
        ) : (
          topics.map((t) => (
            <div key={t.topicId} className="list-item row">
              <div className="grow">
                <b>{t.name}</b> <span className="muted small">{t.subfield}</span>
                <div className="small muted">
                  In {t.count} liked paper{t.count > 1 ? "s" : ""}
                  {t.closestCategory ? `; closest category: ${t.closestCategory}` : ""}
                </div>
              </div>
              <button className="btn small" onClick={() => addTopic(t)}>
                Add as category
              </button>
            </div>
          ))
        )}
      </details>

      <h2>Papers you added ({selfAdded.length})</h2>
      {selfAdded.map((r) => {
        const pl = placements[r.key];
        return (
          <div key={r.key} className="list-item">
            <div className="row">
              <div className="grow">
                <a href={r.url} target="_blank" rel="noreferrer">
                  {r.title}
                </a>
                <div className="small muted">{[r.year, r.venue, r.via === "pdf" ? "from PDF" : null].filter(Boolean).join(" · ")}</div>
              </div>
              <button className="btn small" onClick={() => remove(r.key)}>
                Remove
              </button>
            </div>
            <div className="row small" style={{ marginTop: 4 }}>
              <select value={pl?.category ?? ""} onChange={(e) => place(r.key, e.target.value || null)} aria-label="Category">
                <option value="">No category</option>
                {cats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <span className="muted">
                {pl ? `${pl.by === "you" ? "Set by you" : pl.by === "claude" ? "Placed by Claude" : "Placed automatically"}${pl.why && pl.by !== "you" ? `: ${pl.why}` : ""}` : "Not placed yet"}
              </span>
            </div>
          </div>
        );
      })}

      <h2>Liked from the feed ({likedFeed.length})</h2>
      <RatedList items={likedFeed} onRemove={remove} label="Unlike" />
      <details>
        <summary>Not interested ({disliked.length})</summary>
        <RatedList items={disliked} onRemove={remove} label="Undo" />
      </details>
      <details>
        <summary>Already read or hidden ({hidden.length})</summary>
        <RatedList items={hidden} onRemove={remove} label="Undo" />
      </details>
    </main>
  );
}

function RatedList({ items, onRemove, label }: { items: Rated[]; onRemove: (k: string) => void; label: string }) {
  if (!items.length) return <p className="muted small">None.</p>;
  return (
    <div>
      {items.map((r) => (
        <div key={r.key} className="list-item row">
          <div className="grow">
            <a href={r.url} target="_blank" rel="noreferrer">
              {r.title}
            </a>
            <div className="small muted">{[r.year, r.venue].filter(Boolean).join(" · ")}</div>
          </div>
          <button className="btn small" onClick={() => onRemove(r.key)}>
            {label}
          </button>
        </div>
      ))}
    </div>
  );
}
