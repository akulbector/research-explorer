import { getCategories, getCache, putCache, q } from "./db";
import { feed } from "./modes";
import type { FeedResponse, Mode } from "./types";

// These modes query OpenAlex for every category, so the scheduled cloud task fetches them once a day
// (POST /api/agent/refresh) and the feed only serves the saved lists.
export const DAILY_MODES = ["classics", "rising", "timemachine"] as const;
export type DailyMode = (typeof DAILY_MODES)[number];

// Keep a saved list for a few days so one failed run leaves the previous lists in place.
const KEEP_SECONDS = 4 * 86400;

export function isDailyMode(mode: Mode): mode is DailyMode {
  return (DAILY_MODES as readonly string[]).includes(mode);
}

function sortsFor(mode: DailyMode) {
  return mode === "classics" ? ["", "peryear"] : [""];
}

export function dailyKey(mode: DailyMode, cat?: string, sort?: string) {
  const s = sortsFor(mode).includes(sort ?? "") ? (sort ?? "") : "";
  return `daily:${mode}:${cat || "all"}:${s}`;
}

export async function getDaily(mode: DailyMode, cat?: string, sort?: string) {
  return getCache<FeedResponse>(dailyKey(mode, cat, sort));
}

export type RefreshResult = { mode: DailyMode; lists: number; skipped: number; year?: number; warnings: string[] };

/** Builds and saves the lists for one mode: all categories together, then each category, for every sort. */
export async function refreshDaily(mode: DailyMode): Promise<RefreshResult> {
  const cats = (await getCategories()).filter((c) => c.enabled);
  let year: number | undefined;
  if (mode === "timemachine") {
    const now = new Date().getFullYear();
    year = 1960 + Math.floor(Math.random() * (now - 4 - 1960 + 1));
  }
  const loadedAt = new Date().toISOString();
  const warnings = new Set<string>();
  let lists = 0;
  let skipped = 0;
  // The "all" list runs first and fills the per-category OpenAlex cache that the category lists reuse.
  for (const cat of ["all", ...cats.map((c) => c.id)]) {
    for (const sort of sortsFor(mode)) {
      const res = await feed(mode, { cat, sort, year });
      res.warnings.forEach((w) => warnings.add(w));
      // Do not replace a saved list with an empty one from a failed fetch.
      if (res.papers.length === 0 && res.warnings.length > 0) {
        skipped++;
        continue;
      }
      await putCache(dailyKey(mode, cat, sort), { ...res, loadedAt }, KEEP_SECONDS);
      lists++;
    }
  }
  const result: RefreshResult = { mode, lists, skipped, year, warnings: [...warnings] };
  await q(`INSERT INTO $S.meta (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [
    `daily:${mode}`,
    JSON.stringify({ ...result, at: loadedAt }),
  ]);
  return result;
}
