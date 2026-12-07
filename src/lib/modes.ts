import { categoryWeights, selectCategories } from "./groups";
import { cached, getCache, getCategories, putCache, getPlacements, getRated, type Placement, type Rated } from "./db";
import { arxivRecent, matchesArxivQuery, parseArxivQuery } from "./sources/arxiv";
import { recentBuzz } from "./sources/buzz";
import { BudgetError, works } from "./sources/openalex";
import { s2Citations, s2Id, s2IdFromKey, s2Paper, s2Recommend, s2References } from "./sources/s2";
import { buildProfile, scorePaper, seededRandom } from "./taste";
import type { Category, FeedResponse, Mode, Paper } from "./types";

export type FeedOptions = { cat?: string; seed?: string; year?: number; sort?: string; seedKey?: string };

export function hash(s: string) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0).toString(36);
}

const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86400_000).toISOString().slice(0, 10);

const titleKey = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Several editions or copies of one work often appear; keep the first (highest ranked).
function dedupeTitles(ps: Paper[]): Paper[] {
  const seen = new Set<string>();
  return ps.filter((p) => {
    const k = titleKey(p.title);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function trim(p: Paper): Paper {
  return p.abstract && p.abstract.length > 1800 ? { ...p, abstract: p.abstract.slice(0, 1800) + "…" } : p;
}

class Warnings {
  list: string[] = [];
  add(e: unknown, what: string) {
    const msg = e instanceof BudgetError ? e.message : `${what}: ${e instanceof Error ? e.message : String(e)}`;
    if (!this.list.includes(msg)) this.list.push(msg);
  }
}

function catQueryKey(c: Category) {
  return hash(`${c.openalex ?? ""}|${c.openalexTopics.join(",")}`);
}

async function perCategory(
  cats: Category[],
  warn: Warnings,
  fetcher: (c: Category) => Promise<Paper[]>,
): Promise<Map<string, Paper[]>> {
  const out = new Map<string, Paper[]>();
  const usable = cats.filter((c) => c.openalex || c.openalexTopics.length);
  // A few at a time, so a cold cache does not burst many requests at OpenAlex.
  for (let i = 0; i < usable.length; i += 4) {
    const batch = usable.slice(i, i + 4);
    const res = await Promise.all(
      batch.map((c) =>
        fetcher(c).catch((e) => {
          warn.add(e, `OpenAlex query for ${c.name} failed`);
          return [] as Paper[];
        }),
      ),
    );
    batch.forEach((c, j) => out.set(c.id, res[j]));
  }
  return out;
}

type Ctx = {
  cats: Category[];
  allCats: Category[];
  rated: Rated[];
  exclude: Set<string>;
  placements: Map<string, Placement>;
  warn: Warnings;
  opts: FeedOptions;
};

function attach(
  ctx: Ctx,
  pool: Paper[],
  extra: (p: Paper) => number,
  allowedFor?: (p: Paper) => Set<string> | undefined,
): Paper[] {
  const profile = buildProfile(ctx.allCats, ctx.rated, pool, ctx.placements);
  const names = new Map(ctx.allCats.map((c) => [c.id, c.name]));
  return pool.map((p) => {
    const s = scorePaper(profile, p, allowedFor?.(p));
    relevance.set(p.key, s.catSim);
    return {
      ...p,
      score: s.score + extra(p),
      category: s.category ? names.get(s.category) : undefined,
      similarTo: s.similarTo,
    };
  });
}

// Category similarity from the last attach() call, used to drop off-topic matches.
const relevance = new Map<string, number>();
// Results whose text is this far from their category's profile are dropped. OpenAlex matches
// query words anywhere in the abstract, so highly cited off-topic papers otherwise get in.
export const MIN_RELEVANCE = 0.04;

// Merge per-category lists by rank within each category, so large fields don't crowd out small ones.
function mergeByRank(ctx: Ctx, lists: Map<string, Paper[]>, rankKey: (p: Paper) => number, limit: number) {
  const pool: Paper[] = [];
  const rankFrac = new Map<string, number>();
  const home = new Map<string, string>();
  const seen = new Set<string>();
  for (const [catId, list] of lists) {
    const fresh = list.filter((p) => !ctx.exclude.has(p.key) && p.title).sort((a, b) => rankKey(b) - rankKey(a));
    fresh.forEach((p, i) => {
      const r = 1 - i / Math.max(fresh.length, 1);
      if ((rankFrac.get(p.key) ?? -1) < r) {
        rankFrac.set(p.key, r);
        home.set(p.key, catId);
      }
      if (!seen.has(p.key)) {
        seen.add(p.key);
        pool.push(p);
      }
    });
  }
  const ranked = attach(ctx, pool, (p) => 1.2 * (rankFrac.get(p.key) ?? 0), (p) => new Set([home.get(p.key) ?? ""]));
  const sorted = dedupeTitles(ranked.filter((p) => (relevance.get(p.key) ?? 0) >= MIN_RELEVANCE).sort((a, b) => (b.score ?? 0) - (a.score ?? 0)));
  return fairShare(ctx, sorted, home, limit).map(trim);
}

// Gives each category its share of the list (each group equal, split among its categories), best papers first.
// Places a category cannot fill go to the best remaining papers.
function fairShare(ctx: Ctx, sorted: Paper[], home: Map<string, string>, limit: number) {
  // When filtering by groups, only the selected groups' shares count.
  const filter = ctx.opts.cat;
  const weights = categoryWeights(ctx.cats, filter?.startsWith("g:") ? new Set(filter.slice(2).split(",")) : undefined);
  const taken = new Map<string, number>();
  const picked = new Set<Paper>();
  for (const p of sorted) {
    const cat = home.get(p.key) ?? "";
    const n = taken.get(cat) ?? 0;
    if (n < Math.round(limit * (weights.get(cat) ?? 0))) {
      picked.add(p);
      taken.set(cat, n + 1);
    }
  }
  for (const p of sorted) {
    if (picked.size >= limit) break;
    picked.add(p);
  }
  return sorted.filter((p) => picked.has(p)).slice(0, limit);
}

async function modeNew(ctx: Ctx): Promise<Partial<FeedResponse>> {
  const withArxiv = ctx.allCats.filter((c) => c.enabled && c.arxiv);
  const query = withArxiv.map((c) => `(${c.arxiv})`).join(" OR ");
  const parsed = new Map(withArxiv.map((c) => [c.id, parseArxivQuery(c.arxiv!)]));
  const wanted = new Set(ctx.cats.map((c) => c.id));

  const [arxivPapers, oaLists, { buzz, warnings }] = await Promise.all([
    query
      ? cached(`arxiv:new:${hash(query)}:${today()}`, 6 * 3600, async () =>
          (await arxivRecent(query, 7)).map((p) => trim(p) as Paper & { cats: string[] }),
        ).catch((e) => {
          ctx.warn.add(e, "arXiv query failed");
          return [] as (Paper & { cats: string[] })[];
        })
      : Promise.resolve([] as (Paper & { cats: string[] })[]),
    perCategory(ctx.cats, ctx.warn, (c) =>
      cached(`oa:new:${c.id}:${catQueryKey(c)}:${today()}`, 24 * 3600, async () =>
        (
          await works({
            search: c.openalex,
            topics: c.openalexTopics,
            filters: [`from_publication_date:${daysAgo(7)}`, `to_publication_date:${today()}`, "has_abstract:true"],
            sort: "publication_date:desc",
            perPage: c.arxiv ? 10 : 30,
          })
        ).map(trim),
      ),
    ),
    recentBuzz(7),
  ]);
  warnings.forEach((w) => ctx.warn.add(new Error(w), "Buzz"));

  const allowed = new Map<string, Set<string>>();
  const pool: Paper[] = [];
  for (const p of arxivPapers) {
    const cats = new Set([...parsed].filter(([, node]) => matchesArxivQuery(node, p)).map(([id]) => id));
    const hit = [...cats].filter((id) => wanted.has(id));
    if (!hit.length) continue;
    allowed.set(p.key, new Set(hit));
    const { cats: _c, ...rest } = p;
    void _c;
    pool.push(rest);
  }
  for (const [catId, list] of oaLists) {
    for (const p of list) {
      if (allowed.has(p.key)) {
        allowed.get(p.key)!.add(catId);
        continue;
      }
      allowed.set(p.key, new Set([catId]));
      pool.push(p);
    }
  }
  const fresh = pool.filter((p) => !ctx.exclude.has(p.key));
  for (const p of fresh) {
    const b = p.arxiv ? buzz[p.arxiv] : undefined;
    p.hf = b?.hf;
    p.bsky = b?.bsky;
  }
  const ranked = attach(
    ctx,
    fresh,
    (p) => 0.06 * Math.log1p(p.hf ?? 0) + 0.04 * Math.log1p(p.bsky ?? 0),
    (p) => allowed.get(p.key),
  );
  const sortBy = ctx.opts.sort === "buzz" ? (p: Paper) => (p.hf ?? 0) * 3 + (p.bsky ?? 0) + (p.score ?? 0) : (p: Paper) => p.score ?? 0;
  ranked.sort((a, b) => sortBy(b) - sortBy(a));
  return {
    papers: dedupeTitles(ranked).slice(0, 80),
    info: `${fresh.length} papers from the last 7 days (${arxivPapers.length} from arXiv before category filtering).`,
  };
}

async function modeClassics(ctx: Ctx): Promise<Partial<FeedResponse>> {
  const lists = await perCategory(ctx.cats, ctx.warn, (c) =>
    cached(`oa:classics:${c.id}:${catQueryKey(c)}`, 7 * 86400, async () =>
      (await works({ search: c.openalex, topics: c.openalexTopics, sort: "cited_by_count:desc", perPage: 100 })).map(trim),
    ),
  );
  const byPerYear = ctx.opts.sort === "peryear";
  return {
    papers: mergeByRank(ctx, lists, (p) => (byPerYear ? (p.citationsPerYear ?? 0) : (p.citations ?? 0)), 60),
    info: "Most-cited work in each category, ranked within its category so that large fields do not crowd out small ones. Papers you have reacted to are skipped.",
  };
}

async function modeTimeMachine(ctx: Ctx): Promise<Partial<FeedResponse>> {
  const now = new Date().getFullYear();
  let year = ctx.opts.year;
  if (!year) {
    const rnd = seededRandom(`${today()}:${ctx.opts.seed ?? "0"}`);
    year = 1960 + Math.floor(rnd() * (now - 4 - 1960 + 1));
  }
  const y = year;
  const lists = await perCategory(ctx.cats, ctx.warn, (c) =>
    cached(`oa:tm:${c.id}:${catQueryKey(c)}:${y}`, 30 * 86400, async () =>
      (
        await works({
          search: c.openalex,
          topics: c.openalexTopics,
          filters: [`publication_year:${y}`],
          sort: "cited_by_count:desc",
          perPage: 25,
        })
      ).map(trim),
    ),
  );
  const papers = mergeByRank(ctx, lists, (p) => p.citations ?? 0, 60);
  return {
    year: y,
    papers,
    info: papers.length < 10 ? `Not much indexed for ${y} in these categories.` : `The most-cited papers from ${y} in your categories.`,
  };
}

async function modeRising(ctx: Ctx): Promise<Partial<FeedResponse>> {
  const from = daysAgo(3 * 365);
  const lists = await perCategory(ctx.cats, ctx.warn, (c) =>
    cached(`oa:rising:${c.id}:${catQueryKey(c)}:${today().slice(0, 7)}`, 3 * 86400, async () =>
      (
        await works({
          search: c.openalex,
          topics: c.openalexTopics,
          filters: [`from_publication_date:${from}`],
          sort: "cited_by_count:desc",
          perPage: 100,
        })
      ).map(trim),
    ),
  );
  for (const list of lists.values())
    for (const p of list) {
      const t = p.date ? Date.parse(p.date) : p.year ? Date.parse(`${p.year}-07-01`) : NaN;
      const age = Number.isFinite(t) ? Math.max(0.25, (Date.now() - t) / (365.25 * 86400_000)) : 1;
      p.citationsPerYear = (p.citations ?? 0) / age;
    }
  return {
    papers: mergeByRank(ctx, lists, (p) => p.citationsPerYear ?? 0, 60),
    info: "Papers from the last 3 years ranked by citations per year since publication.",
  };
}

async function modeRabbitHole(ctx: Ctx): Promise<Partial<FeedResponse>> {
  const liked = ctx.rated.filter((r) => r.value > 0 && s2Id(r)).map((r) => ({ key: r.key, title: r.title, id: s2Id(r)! }));
  const seedsAll = liked.map((r) => ({ key: r.key, title: r.title }));
  const seedKey = ctx.opts.seedKey;
  let chosen = seedKey ? liked.filter((r) => r.key === seedKey) : liked.slice(0, 3);
  // A paper picked with "Follow citations" does not need to be upvoted.
  if (seedKey && !chosen.length) {
    const id = s2IdFromKey(seedKey);
    if (!id) return { papers: [], seeds: seedsAll, info: "Citations are not available for this paper." };
    // Only a found paper is cached, so a failed lookup is retried next time.
    let found = await getCache<Paper>(`s2:paper:${id}`);
    if (!found) {
      found = await s2Paper(id).catch(() => null);
      if (found) await putCache(`s2:paper:${id}`, found, 7 * 86400);
    }
    chosen = [{ key: seedKey, title: found?.title ?? "this paper", id }];
    seedsAll.unshift({ key: seedKey, title: chosen[0].title });
  }
  if (!chosen.length) return { papers: [], seeds: [], info: "Upvote a paper, or add one in the Library, to start a rabbit hole." };
  const pool = new Map<string, Paper & { rel: string[]; infl: boolean }>();
  for (const seed of chosen) {
    const id = seed.id;
    const edges = await cached(`s2:edges:${id}`, 7 * 86400, async () => {
      const [refs, cites] = await Promise.all([s2References(id), s2Citations(id)]);
      return { refs: refs.map(trim), cites: cites.map(trim) };
    }).catch((e) => {
      ctx.warn.add(e, `Semantic Scholar lookup for "${seed.title.slice(0, 60)}" failed`);
      return { refs: [], cites: [] };
    });
    const short = seed.title.length > 60 ? seed.title.slice(0, 57) + "…" : seed.title;
    for (const [list, rel] of [
      [edges.refs, `Cited by "${short}"`],
      [edges.cites, `Cites "${short}"`],
    ] as const) {
      for (const p of list as (Paper & { influential?: boolean })[]) {
        if (ctx.exclude.has(p.key) || chosen.some((c) => c.key === p.key)) continue;
        const cur = pool.get(p.key);
        if (cur) {
          cur.rel.push(rel);
          cur.infl ||= !!p.influential;
        } else pool.set(p.key, { ...p, rel: [rel], infl: !!p.influential });
      }
    }
  }
  const list = [...pool.values()];
  const ranked = attach(ctx, list, (p) => {
    const x = pool.get(p.key)!;
    return 0.08 * Math.log1p(p.citations ?? 0) + 0.25 * (x.rel.length - 1) + (x.infl ? 0.1 : 0);
  });
  for (const p of ranked) {
    const x = pool.get(p.key)!;
    p.note = x.rel.join(" · ") + (x.infl ? " · influential citation" : "");
  }
  ranked.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  return {
    seeds: seedsAll,
    papers: dedupeTitles(ranked).slice(0, 80).map(trim),
    info: `References and citations of ${chosen.length === 1 ? "one paper" : `your ${chosen.length} most recent upvotes`}, from Semantic Scholar.`,
  };
}

async function modeForYou(ctx: Ctx): Promise<Partial<FeedResponse>> {
  const pos = ctx.rated.filter((r) => r.value > 0).map(s2Id).filter(Boolean) as string[];
  const neg = ctx.rated.filter((r) => r.value < 0).map(s2Id).filter(Boolean) as string[];
  if (!pos.length) return { papers: [], info: "Like a paper, or add one in the Library, to get recommendations." };
  const recs = await cached(`s2:rec:${hash(pos.join(",") + "|" + neg.join(","))}`, 86400, async () =>
    (await s2Recommend(pos.slice(0, 60), neg.slice(0, 60))).map(trim),
  ).catch((e) => {
    ctx.warn.add(e, "Semantic Scholar recommendations failed");
    return [] as Paper[];
  });
  const ranked = attach(ctx, recs.filter((p) => !ctx.exclude.has(p.key)), () => 0);
  ranked.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  return { papers: dedupeTitles(ranked), info: "Semantic Scholar recommendations from the papers you liked and disliked, re-ranked by your taste profile." };
}

export async function feed(mode: Mode, opts: FeedOptions): Promise<FeedResponse> {
  const [allCats, rated, placements] = await Promise.all([getCategories(), getRated(), getPlacements()]);
  const enabled = allCats.filter((c) => c.enabled);
  const cats = selectCategories(enabled, opts.cat);
  const ctx: Ctx = { cats, allCats: enabled, rated, exclude: new Set(rated.map((r) => r.key)), placements, warn: new Warnings(), opts };
  const fns: Record<Mode, (c: Ctx) => Promise<Partial<FeedResponse>>> = {
    new: modeNew,
    classics: modeClassics,
    timemachine: modeTimeMachine,
    rising: modeRising,
    rabbithole: modeRabbitHole,
    foryou: modeForYou,
  };
  const res = await fns[mode](ctx);
  return { mode, papers: res.papers ?? [], info: res.info, year: res.year, seeds: res.seeds, warnings: ctx.warn.list };
}
