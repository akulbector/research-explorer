"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PaperCard } from "@/components/paper-card";
import { SwipeDeck } from "@/components/swipe-deck";
import { useOwner } from "@/lib/owner";
import type { Group } from "@/lib/groups";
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

// group: one or more group ids separated by commas. cat: "all" (every category in those groups) or category ids separated by commas.
type Params = { mode: Mode; group: string; cat: string; sort: string; seedKey: string };

const GROUP_KEY = "re_groups";
const DEFAULT_GROUPS = "stats,ml";
type View = "list" | "swipe";

function readParams(): Params {
  const u = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
  return {
    mode: (u.get("mode") as Mode) || "new",
    group: u.get("group") || (typeof window === "undefined" ? null : localStorage.getItem(GROUP_KEY)) || DEFAULT_GROUPS,
    cat: u.get("cat") || "all",
    sort: u.get("sort") || "",
    seedKey: u.get("seedKey") || "",
  };
}

export default function Feed() {
  const [params, setParams] = useState<Params | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [data, setData] = useState<FeedResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqId = useRef(0);
  const [view, setView] = useState<View>("list");
  const viewRef = useRef<View>("list");
  const owner = useOwner();

  useEffect(() => {
    // Read the URL after mount so server and client render the same markup.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setParams(readParams());
    if (new URLSearchParams(window.location.search).get("view") === "swipe") {
      viewRef.current = "swipe";
      setView("swipe");
    }
    fetch("/api/categories")
      .then((r) => r.json())
      .then((d) => {
        const enabled = (d.categories ?? []).filter((c: Category) => c.enabled);
        setCats(enabled);
        setGroups((d.groups ?? []).filter((g: Group) => enabled.some((c: Category) => c.groups?.includes(g.id))));
      });
  }, []);

  const load = useCallback(async (p: Params) => {
    const id = ++reqId.current;
    setLoading(true);
    setError(null);
    const q = new URLSearchParams();
    q.set("mode", p.mode);
    if (p.cat !== "all") q.set("cat", p.cat);
    else q.set("cat", `g:${p.group}`);
    if (p.sort) q.set("sort", p.sort);
    if (p.mode === "rabbithole" && p.seedKey) q.set("seedKey", p.seedKey);
    const url = new URLSearchParams(q);
    if (p.cat === "all") url.delete("cat");
    else url.set("cat", p.cat);
    url.set("group", p.group);
    localStorage.setItem(GROUP_KEY, p.group);
    if (viewRef.current === "swipe") url.set("view", "swipe");
    window.history.replaceState(null, "", `/?${url.toString()}`);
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

  function changeView(v: View) {
    viewRef.current = v;
    setView(v);
    const url = new URLSearchParams(window.location.search);
    if (v === "swipe") url.set("view", "swipe");
    else url.delete("view");
    window.history.replaceState(null, "", `/?${url.toString()}`);
  }

  if (!params) return <div className="spinner">Loading…</div>;
  const set = (patch: Partial<Params>) => setParams({ ...params, ...patch });

  const rabbitHole = (p: Paper) => set({ mode: "rabbithole", seedKey: p.key, cat: "all" });
  // Chip colour for a paper: the first group of its category.
  const groupOfName = new Map(cats.map((c) => [c.name, c.groups?.[0] ?? "other"]));
  const selectedGroups = new Set(params.group.split(","));
  const inGroup = cats.filter((c) => c.groups?.some((g) => selectedGroups.has(g)));
  // Adds or removes a group. At least one group stays selected.
  const toggleGroup = (id: string) => {
    const next = new Set(selectedGroups);
    if (next.has(id)) {
      if (next.size > 1) next.delete(id);
    } else next.add(id);
    return groups.filter((g) => next.has(g.id)).map((g) => g.id).join(",") || id;
  };
  const chosen = new Set(params.cat === "all" ? [] : params.cat.split(","));
  // Adds or removes a category from the selection; removing the last one goes back to the whole group.
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next.size ? [...next].join(",") : "all";
  };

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

        <div className="row" role="group" aria-label="View">
          <button className={`tab small${view === "list" ? " active" : ""}`} onClick={() => changeView("list")}>
            List
          </button>
          <button className={`tab small${view === "swipe" ? " active" : ""}`} onClick={() => changeView("swipe")}>
            Swipe
          </button>
        </div>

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
        <>
          <div className="tabs scroll">
            {groups.map((g) => (
              <button
                key={g.id}
                className={`tab small g-${g.id}${selectedGroups.has(g.id) ? " active" : ""}`}
                onClick={() => set({ group: toggleGroup(g.id), cat: "all" })}
              >
                {g.name}
              </button>
            ))}
          </div>
          {inGroup.length > 1 ? (
            <div className="tabs scroll sub">
              {[{ id: "all", name: selectedGroups.size > 1 ? "All in these groups" : "All in this group" }, ...inGroup].map((c) => (
                <button
                  key={c.id}
                  className={`tab small${(c.id === "all" ? params.cat === "all" : chosen.has(c.id)) ? " active" : ""}`}
                  onClick={() => set({ cat: c.id === "all" ? "all" : toggle(c.id) })}
                >
                  {c.name}
                </button>
              ))}
            </div>
          ) : null}
        </>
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
          {data.info && view === "list" ? <p className="info">{data.info}</p> : null}
          {data.loadedAt && (DAILY.includes(data.mode) || owner === false) ? (
            <p className="info">Fetched {new Date(data.loadedAt).toLocaleString()}.</p>
          ) : null}
          {data.papers.length === 0 ? <p className="muted">No papers here yet.</p> : null}
          {view === "swipe" && data.papers.length ? (
            <SwipeDeck papers={data.papers} canAct={owner === true} onRabbitHole={rabbitHole} groupOf={(p) => groupOfName.get(p.category ?? "")} />
          ) : (
            data.papers.map((p) => <PaperCard key={p.key} paper={p} onRabbitHole={rabbitHole} canAct={owner === true} group={groupOfName.get(p.category ?? "")} />)
          )}
        </>
      ) : null}
    </main>
  );
}
