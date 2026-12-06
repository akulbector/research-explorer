"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PaperCard } from "@/components/paper-card";
import type { Category, FeedResponse, Mode, Paper } from "@/lib/types";

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: "new", label: "New", hint: "Last 7 days" },
  { id: "classics", label: "Classics", hint: "Most cited" },
  { id: "timemachine", label: "Time machine", hint: "A random year" },
  { id: "rising", label: "Rising", hint: "Last 3 years" },
  { id: "rabbithole", label: "Rabbit hole", hint: "Citations of your likes" },
  { id: "foryou", label: "For you", hint: "Recommended" },
];

type Params = { mode: Mode; cat: string; sort: string; seed: string; year: string; seedKey: string };

function readParams(): Params {
  const u = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
  return {
    mode: (u.get("mode") as Mode) || "new",
    cat: u.get("cat") || "all",
    sort: u.get("sort") || "",
    seed: u.get("seed") || "0",
    year: u.get("year") || "",
    seedKey: u.get("seedKey") || "",
  };
}

export default function Feed() {
  const [params, setParams] = useState<Params | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [data, setData] = useState<FeedResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [yearInput, setYearInput] = useState("");
  const reqId = useRef(0);

  useEffect(() => {
    // Read the URL after mount so server and client render the same markup.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setParams(readParams());
    fetch("/api/categories")
      .then((r) => r.json())
      .then((d) => setCats((d.categories ?? []).filter((c: Category) => c.enabled)));
  }, []);

  const load = useCallback(async (p: Params) => {
    const id = ++reqId.current;
    setLoading(true);
    setError(null);
    const q = new URLSearchParams();
    q.set("mode", p.mode);
    if (p.cat !== "all") q.set("cat", p.cat);
    if (p.sort) q.set("sort", p.sort);
    if (p.mode === "timemachine") {
      if (p.year) q.set("year", p.year);
      else q.set("seed", p.seed);
    }
    if (p.mode === "rabbithole" && p.seedKey) q.set("seedKey", p.seedKey);
    window.history.replaceState(null, "", `/?${q.toString()}`);
    try {
      const res = await fetch(`/api/feed?${q.toString()}`);
      const body = await res.json();
      if (id !== reqId.current) return;
      if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
      setData(body);
      if (body.year) setYearInput(String(body.year));
    } catch (e) {
      if (id === reqId.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Fetching on parameter change is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (params) load(params);
  }, [params, load]);

  if (!params) return <div className="spinner">Loading…</div>;
  const set = (patch: Partial<Params>) => setParams({ ...params, ...patch });

  const rabbitHole = (p: Paper) => set({ mode: "rabbithole", seedKey: p.key, cat: "all" });

  return (
    <main>
      <div className="tabs">
        {MODES.map((m) => (
          <button
            key={m.id}
            className={`tab${params.mode === m.id ? " active" : ""}`}
            title={m.hint}
            onClick={() => set({ mode: m.id, sort: "", year: "", seedKey: "" })}
          >
            {m.label}
          </button>
        ))}
      </div>

      <div className="controls">
        {params.mode !== "rabbithole" && params.mode !== "foryou" ? (
          <select value={params.cat} onChange={(e) => set({ cat: e.target.value })} aria-label="Category">
            <option value="all">All categories</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        ) : null}

        {params.mode === "new" ? (
          <select value={params.sort} onChange={(e) => set({ sort: e.target.value })} aria-label="Sort">
            <option value="">Sort by fit to my taste</option>
            <option value="buzz">Sort by buzz</option>
          </select>
        ) : null}

        {params.mode === "classics" ? (
          <select value={params.sort} onChange={(e) => set({ sort: e.target.value })} aria-label="Sort">
            <option value="">Rank by total citations</option>
            <option value="peryear">Rank by citations per year</option>
          </select>
        ) : null}

        {params.mode === "timemachine" ? (
          <>
            <button className="btn" onClick={() => set({ year: "", seed: String(Number(params.seed) + 1) })}>
              Another year
            </button>
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                set({ year: yearInput });
              }}
            >
              <input type="number" min={1900} max={new Date().getFullYear()} value={yearInput} onChange={(e) => setYearInput(e.target.value)} aria-label="Year" />
              <button className="btn" type="submit">
                Go
              </button>
            </form>
          </>
        ) : null}

        {params.mode === "rabbithole" && data?.seeds?.length ? (
          <select value={params.seedKey} onChange={(e) => set({ seedKey: e.target.value })} aria-label="Starting paper">
            <option value="">Your 3 most recent likes</option>
            {data.seeds.map((s) => (
              <option key={s.key} value={s.key}>
                {s.title.length > 80 ? s.title.slice(0, 77) + "…" : s.title}
              </option>
            ))}
          </select>
        ) : null}

        <button className="btn" onClick={() => load(params)} disabled={loading}>
          Refresh
        </button>
      </div>

      {data?.mode === "timemachine" && data.year ? <h2 style={{ marginTop: 8 }}>{data.year}</h2> : null}
      {data?.warnings.map((w) => (
        <div key={w} className="warn">
          {w}
        </div>
      ))}
      {error ? <div className="warn">{error}</div> : null}
      {loading ? (
        <div className="spinner">Loading papers. The first load of a mode can take up to a minute while sources are fetched.</div>
      ) : data ? (
        <>
          {data.info ? <p className="info">{data.info}</p> : null}
          {data.papers.length === 0 ? <p className="muted">No papers here yet.</p> : null}
          {data.papers.map((p) => (
            <PaperCard key={p.key} paper={p} onRabbitHole={rabbitHole} />
          ))}
        </>
      ) : null}
    </main>
  );
}
