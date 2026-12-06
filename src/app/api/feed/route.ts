import { NextResponse } from "next/server";
import { isOwner } from "@/lib/auth";
import { getDaily, isDailyMode } from "@/lib/daily";
import { getCache, putCache } from "@/lib/db";
import { fail } from "@/lib/http";
import { feed } from "@/lib/modes";
import type { FeedResponse, Mode } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

const MODES: Mode[] = ["new", "classics", "timemachine", "rising", "rabbithole", "foryou"];
// How long a list the owner loaded stays available to visitors.
const SAVED_SECONDS = 60 * 60 * 24 * 60;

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
  // One key for this exact view, and one for the latest list in this mode and category.
  const viewKey = `view:${mode}:${opts.cat ?? "all"}:${opts.sort ?? ""}:${opts.year ?? opts.seed ?? ""}:${opts.seedKey ?? ""}`;
  const latestKey = `view:${mode}:${opts.cat ?? "all"}`;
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
      await Promise.all([putCache(viewKey, res, SAVED_SECONDS), putCache(latestKey, res, SAVED_SECONDS)]);
      return NextResponse.json(res);
    }
    // Visitors only see lists the owner already loaded, so they never spend the source budgets.
    const exact = await getCache<FeedResponse>(viewKey);
    if (exact) return NextResponse.json(exact);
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
