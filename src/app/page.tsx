"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PaperCard } from "@/components/paper-card";
import { useOwner } from "@/lib/owner";
import type { Category, FeedResponse, Mode, Paper } from "@/lib/types";

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: "new", label: "New", hint: "last 7 days" },
  { id: "classics", label: "Classics", hint: "most cited" },
  { id: "timemachine", label: "Time machine", hint: "a random year, picked each day" },
  { id: "rising", label: "Rising", hint: "last 3 years" },
  { id: "rabbithole", label: "Rabbit hole", hint: "citations of your likes" },
  { id: "foryou", label: "For you", hint: "recommended from your likes" },
];

// Fetched once a day by the scheduled cloud task. The feed only shows the saved lists.
const DAILY: Mode[] = ["classics", "rising", "timemachine"];

type Params = { mode: Mode; cat: string; sort: string; seedKey: string };

function readParams(): Params {
  const u = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
  return {
    mode: (u.get("mode") as Mode) || "new",
    cat: u.get("cat") || "all",
    sort: u.get("sort") || "",
    seedKey: u.get("seedKey") || "",
  };
}

export default function Feed() {
  const [params, setParams] = useState<Params | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [data, setData] = useState<FeedResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqId = useRef(0);
  const owner = useOwner();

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
    if (p.mode === "rabbithole" && p.seedKey) q.set("seedKey", p.seedKey);
    window.history.replaceState(null, "", `/?${q.toString()}`);
    try {
      const res = await fetch(`/api/feed?${q.toString()}`);
      const body = await res.json();
      if (id !== reqId.current) return;
      if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
      setData(body);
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
      <div className="controls">
        <select
          value={params.mode}
          onChange={(e) => set({ mode: e.target.value as Mode, sort: "", seedKey: "" })}
          aria-label="Mode"
        >
          {MODES.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}: {m.hint}
            </option>
          ))}
        </select>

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

        {DAILY.includes(params.mode) ? null : (
          <button
            className="btn"
            onClick={() => load(params)}
            disabled={loading || owner !== true}
            title={owner === false ? "Sign in to use this" : undefined}
          >
            Refresh
          </button>
        )}
      </div>

      {params.mode !== "rabbithole" && params.mode !== "foryou" ? (
        <div className="tabs">
          {[{ id: "all", name: "All categories" }, ...cats].map((c) => (
            <button key={c.id} className={`tab small${params.cat === c.id ? " active" : ""}`} onClick={() => set({ cat: c.id })}>
              {c.name}
            </button>
          ))}
        </div>
      ) : null}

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
          {data.loadedAt && (DAILY.includes(data.mode) || owner === false) ? (
            <p className="info">Fetched {new Date(data.loadedAt).toLocaleString()}.</p>
          ) : null}
          {data.papers.length === 0 ? <p className="muted">No papers here yet.</p> : null}
          {data.papers.map((p) => (
            <PaperCard key={p.key} paper={p} onRabbitHole={rabbitHole} canAct={owner === true} />
          ))}
        </>
      ) : null}
    </main>
  );
}
