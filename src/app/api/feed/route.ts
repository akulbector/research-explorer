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
    sort: u.searchParams.get("sort") ?? undefined,
    seedKey: u.searchParams.get("seedKey") ?? undefined,
  };
  const viewKey = keyFor(mode, opts);
  const latestKey = latestViewKey(mode, opts.cat);
  try {
    if (isDailyMode(mode)) {
      // Fetched once a day by the scheduled cloud task, for everyone.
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
      const name = (await getCategories()).find((c) => c.id === opts.cat)?.name;
      if (all && name) return NextResponse.json({ ...all, papers: all.papers.filter((p) => p.category === name) });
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
