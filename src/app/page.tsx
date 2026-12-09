"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PaperCard } from "@/components/paper-card";
import { GroupBar } from "@/components/group-bar";
import { Reader, useWide } from "@/components/reader";
import { SwipeDeck } from "@/components/swipe-deck";
import { useOwner } from "@/lib/owner";
import { periodLabel } from "@/lib/period";
import type { Group } from "@/lib/groups";
import type { Category, FeedResponse, Mode, Paper } from "@/lib/types";

const MODES: { id: Mode; label: string }[] = [
  { id: "new", label: "New" },
  { id: "classics", label: "Classics" },
  { id: "timemachine", label: "Time machine" },
  { id: "rising", label: "Rising" },
  { id: "rabbithole", label: "Rabbit hole" },
  { id: "foryou", label: "For you" },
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

function syncUrl(p: Params) {
  const url = new URLSearchParams();
  url.set("mode", p.mode);
  if (p.cat !== "all") url.set("cat", p.cat);
  if (p.sort) url.set("sort", p.sort);
  if (p.mode === "rabbithole" && p.seedKey) url.set("seedKey", p.seedKey);
  url.set("group", p.group);
  localStorage.setItem(GROUP_KEY, p.group);
  if (new URLSearchParams(window.location.search).get("view") === "swipe") url.set("view", "swipe");
  window.history.replaceState(null, "", `/?${url.toString()}`);
}

export default function Feed() {
  const [params, setParams] = useState<Params | null>(null);
  const wide = useWide();
  const [cats, setCats] = useState<Category[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [data, setData] = useState<FeedResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqId = useRef(0);
  const [view, setView] = useState<View>("list");
  const viewRef = useRef<View>("list");
  // "Follow citations" remembers the list and card it left, so Back returns to them without refetching.
  const [backTo, setBackTo] = useState<{ params: Params; data: FeedResponse | null; index: number; scrollY: number } | null>(null);
  const [resume, setResume] = useState(0);
  const deckIndex = useRef(0);
  const skipLoad = useRef(false);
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
    syncUrl(p);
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
    if (!params) return;
    if (skipLoad.current) {
      skipLoad.current = false;
      syncUrl(params);
      return;
    }
    load(params);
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
  const set = (patch: Partial<Params>) => {
    if (patch.mode && patch.mode !== "rabbithole") setBackTo(null);
    setResume(0);
    setParams({ ...params, ...patch });
  };

  const rabbitHole = (p: Paper) => {
    setBackTo({ params, data, index: deckIndex.current, scrollY: window.scrollY });
    set({ mode: "rabbithole", seedKey: p.key, cat: "all" });
  };
  const goBack = () => {
    if (!backTo) return;
    reqId.current++; // Ignore the Rabbit hole request if it is still loading.
    skipLoad.current = true;
    setLoading(false);
    setError(null);
    setResume(backTo.index);
    setData(backTo.data);
    setParams(backTo.params);
    setBackTo(null);
    const y = backTo.scrollY;
    requestAnimationFrame(() => window.scrollTo(0, y));
  };
  // Chip colour for a paper: the first group of its category.
  const groupOfName = new Map(cats.map((c) => [c.name, c.groups?.[0] ?? "other"]));
  return (
    <main>
      <div className="controls nowrap">
        <select
          className="grow"
          value={params.mode}
          onChange={(e) => set({ mode: e.target.value as Mode, sort: "", seedKey: "" })}
          aria-label="Mode"
        >
          {MODES.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
        {params.mode === "new" ? (
          <select className="shrink" value={params.sort} onChange={(e) => set({ sort: e.target.value })} aria-label="Sort">
            <option value="">Best fit</option>
            <option value="buzz">Buzz</option>
          </select>
        ) : null}
        {params.mode === "classics" ? (
          <select className="shrink" value={params.sort} onChange={(e) => set({ sort: e.target.value })} aria-label="Sort">
            <option value="">Total</option>
            <option value="peryear">Per year</option>
          </select>
        ) : null}
        <div className="segmented" role="group" aria-label="View">
          <button
            className={view === "list" ? "active" : ""}
            aria-pressed={view === "list"}
            aria-label="List"
            title="List"
            onClick={() => changeView("list")}
          >
            ☰
          </button>
          <button
            className={view === "swipe" ? "active" : ""}
            aria-pressed={view === "swipe"}
            aria-label="Swipe"
            title="Swipe"
            onClick={() => changeView("swipe")}
          >
            ⇆
          </button>
        </div>
        {DAILY.includes(params.mode) ? null : (
          <button
            className="btn icon"
            onClick={() => load(params)}
            disabled={loading || owner !== true}
            aria-label="Refresh"
            title={owner === false ? "Sign in to use this" : "Refresh"}
          >
            ↻
          </button>
        )}
      </div>

      {params.mode !== "rabbithole" && params.mode !== "foryou" ? (
        <GroupBar groups={groups} cats={cats} group={params.group} cat={params.cat} onChange={(group, cat) => set({ group, cat })} />
      ) : null}

      {backTo || (params.mode === "rabbithole" && data?.seeds?.length) || (data?.mode === "timemachine" && data.year) ? (
        <div className="controls nowrap">
          {backTo ? (
            <button className="btn" onClick={goBack}>
              ← {MODES.find((m) => m.id === backTo.params.mode)?.label}
            </button>
          ) : null}
          {params.mode === "rabbithole" && data?.seeds?.length ? (
            <select className="grow" value={params.seedKey} onChange={(e) => set({ seedKey: e.target.value })} aria-label="Starting paper">
              <option value="">Your 3 most recent likes</option>
              {data.seeds.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.title.length > 80 ? s.title.slice(0, 77) + "…" : s.title}
                </option>
              ))}
            </select>
          ) : null}

          {data?.mode === "timemachine" && data.year ? <span className="year">{periodLabel(data.year, data.month)}</span> : null}
        </div>
      ) : null}

      {data?.warnings.map((w) => (
        <div key={w} className="warn">
          {w}
        </div>
      ))}
      {error ? <div className="warn">{error}</div> : null}
      {loading ? (
        <div className="spinner">Loading…</div>
      ) : data ? (
        <>
          {data.papers.length === 0 ? <p className="muted">{data.info ?? "No papers."}</p> : null}
          {view === "swipe" && data.papers.length ? (
            <SwipeDeck
              hideYear={params.mode === "new"}
              papers={data.papers}
              startIndex={resume}
              onIndex={(i) => {
                deckIndex.current = i;
              }}
              canAct={owner === true}
              onRabbitHole={rabbitHole}
              groupOf={(p) => groupOfName.get(p.category ?? "")}
            />
          ) : wide && data.papers.length ? (
            <Reader
              key={data.papers[0].key}
              papers={data.papers}
              canAct={owner === true}
              onRabbitHole={rabbitHole}
              groupOf={(p) => groupOfName.get(p.category ?? "")}
              hideYear={params.mode === "new"}
            />
          ) : (
            data.papers.map((p) => (
              <PaperCard
                hideYear={params.mode === "new"}
                key={p.key}
                paper={p}
                onRabbitHole={rabbitHole}
                canAct={owner === true}
                group={groupOfName.get(p.category ?? "")}
              />
            ))
          )}
        </>
      ) : null}
    </main>
  );
}
