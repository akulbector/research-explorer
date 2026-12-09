import { selectCategories } from "@/lib/groups";
import { NextResponse } from "next/server";
import { isOwner } from "@/lib/auth";
import { VIEW_SECONDS, getDaily, isDailyMode, latestViewKey, viewKey as keyFor } from "@/lib/daily";
import { getCache, getCategories, putCache } from "@/lib/db";
import { fail } from "@/lib/http";
import { feed } from "@/lib/modes";
import type { FeedResponse, Mode } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

const MODES: Mode[] = ["new", "classics", "timemachine", "rising", "rabbithole", "foryou"];

export async function GET(req: Request) {
  const u = new URL(req.url);
  const mode = (u.searchParams.get("mode") ?? "new") as Mode;
  if (!MODES.includes(mode)) return fail(new Error("Unknown mode"), 400);
  const opts = {
    cat: u.searchParams.get("cat") ?? undefined,
    seed: u.searchParams.get("seed") ?? undefined,
    year: Number(u.searchParams.get("year")) || undefined,
    month: Number(u.searchParams.get("month")) || undefined,
    sort: u.searchParams.get("sort") ?? undefined,
    seedKey: u.searchParams.get("seedKey") ?? undefined,
  };
  const viewKey = keyFor(mode, opts);
  const latestKey = latestViewKey(mode, opts.cat);
  try {
    if (isDailyMode(mode)) {
      // Fetched once a day by the scheduled cloud task, for everyone.
      // Several groups or categories: combine their saved lists, taking turns so each gets an equal share.
      if (opts.cat?.includes(",")) {
        const parts = opts.cat.startsWith("g:") ? opts.cat.slice(2).split(",").map((g) => `g:${g}`) : opts.cat.split(",");
        const lists = (await Promise.all(parts.map((id) => getDaily(mode, id, opts.sort)))).filter(
          (l): l is FeedResponse => l !== null,
        );
        if (lists.length) {
          const seen = new Set<string>();
          const papers = [];
          for (let i = 0; papers.length < 60 && lists.some((l) => i < l.papers.length); i++)
            for (const l of lists) {
              const p = l.papers[i];
              if (p && !seen.has(p.key) && papers.length < 60) {
                seen.add(p.key);
                papers.push(p);
              }
            }
          return NextResponse.json({ ...lists[0], papers, info: lists[0].info });
        }
      }
      const saved = await getDaily(mode, opts.cat, opts.sort);
      if (saved) return NextResponse.json(saved);
      const empty: FeedResponse = {
        mode,
        papers: [],
        warnings: [],
        info: "This list is fetched once a day by the scheduled review and has not been fetched yet.",
      };
      return NextResponse.json(empty);
    }
    if (await isOwner(req)) {
      const res: FeedResponse = {
        ...(await feed(mode, opts)),
        loadedAt: new Date().toISOString(),
      };
      await Promise.all([putCache(viewKey, res, VIEW_SECONDS), putCache(latestKey, res, VIEW_SECONDS)]);
      return NextResponse.json(res);
    }
    // Visitors only see lists the owner already loaded, so they never spend the source budgets.
    const exact = await getCache<FeedResponse>(viewKey);
    if (exact) return NextResponse.json(exact);
    // A category view nobody loaded: use the saved all-categories list, filtered to that category.
    if (opts.cat && opts.cat !== "all") {
      const all =
        (await getCache<FeedResponse>(keyFor(mode, { ...opts, cat: undefined }))) ?? (await getCache<FeedResponse>(latestViewKey(mode)));
      const names = new Set(selectCategories(await getCategories(), opts.cat).map((c) => c.name));
      if (all && names.size) return NextResponse.json({ ...all, papers: all.papers.filter((p) => p.category && names.has(p.category)) });
    }
    const latest = await getCache<FeedResponse>(latestKey);
    if (latest)
      return NextResponse.json({
        ...latest,
        info: [latest.info, "This is the most recent list loaded in this mode."].filter(Boolean).join(" "),
      });
    const empty: FeedResponse = {
      mode,
      papers: [],
      warnings: [],
      info: "This list has not been loaded yet.",
    };
    return NextResponse.json(empty);
  } catch (e) {
    return fail(e);
  }
}
