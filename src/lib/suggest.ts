import { z } from "zod";
import { getCategories, getPlacements, getRated, q, setPlacement, upsertPaper } from "./db";
import { GROUPS } from "./groups";
import { parseArxivQuery } from "./sources/arxiv";
import { workById } from "./sources/openalex";
import { buildProfile, scorePaper } from "./taste";
import type { Category, Paper } from "./types";

export type TopicSuggestion = {
  topicId: string;
  name: string;
  subfield?: string;
  field?: string;
  count: number;
  examples: string[];
  closestCategory?: string;
  closeness: number;
};

// Look up OpenAlex topics for liked papers that don't have them yet (single lookups are free).
export async function fillTopics(papers: Paper[]) {
  const missing = papers.filter((p) => !p.topics?.length && (p.openalex || p.arxiv || p.doi)).slice(0, 25);
  for (const p of missing) {
    const id = p.openalex ?? (p.arxiv ? `doi:10.48550/arxiv.${p.arxiv}` : `doi:${p.doi}`);
    const w = await workById(id).catch(() => null);
    if (w?.topics?.length) {
      p.topics = w.topics;
      p.openalex = w.openalex;
      await upsertPaper({ ...p, topics: w.topics, openalex: w.openalex });
    }
  }
}

export async function topicSuggestions(): Promise<TopicSuggestion[]> {
  const [cats, rated] = await Promise.all([getCategories(true), getRated()]);
  const liked = rated.filter((r) => r.value >= 0);
  await fillTopics(liked);
  const covered = new Set(cats.flatMap((c) => c.openalexTopics));
  const byTopic = new Map<string, TopicSuggestion>();
  for (const p of liked)
    for (const t of p.topics ?? []) {
      if (covered.has(t.id)) continue;
      const cur = byTopic.get(t.id) ?? { topicId: t.id, name: t.name, subfield: t.subfield, field: t.field, count: 0, examples: [], closeness: 0 };
      cur.count++;
      if (cur.examples.length < 3) cur.examples.push(p.title);
      byTopic.set(t.id, cur);
    }
  const profile = buildProfile(cats, rated, []);
  for (const s of byTopic.values()) {
    const sc = scorePaper(profile, { key: s.topicId, title: `${s.name} ${s.subfield ?? ""}`, source: "web" });
    s.closeness = sc.catSim;
    s.closestCategory = cats.find((c) => c.id === sc.category)?.name;
  }
  return [...byTopic.values()].sort((a, b) => b.count - a.count || a.closeness - b.closeness).slice(0, 15);
}

export const NewCategory = z.object({
  name: z.string().min(2).max(80),
  description: z.string().max(600),
  keywords: z.array(z.string().max(60)).max(30),
  arxiv_query: z.string().max(600).nullable(),
  openalex_query: z.string().max(400).nullable(),
  topic_id: z.string().optional(),
  groups: z.array(z.string()).max(3).default([]),
  why: z.string().max(800),
  liked_examples: z.array(z.string()).max(10).default([]),
  example_keys: z.array(z.string()).max(30).default([]),
});

export const PlacementInput = z.object({
  key: z.string(),
  category_id: z.string().nullable(),
  why: z.string().max(600),
});

export const Adjustment = z.object({
  category_id: z.string(),
  add_keywords: z.array(z.string().max(60)).max(30).default([]),
  remove_keywords: z.array(z.string().max(60)).max(30).default([]),
  new_description: z.string().max(600).nullable().default(null),
  new_arxiv_query: z.string().max(600).nullable().default(null),
  new_openalex_query: z.string().max(400).nullable().default(null),
  why: z.string().max(800),
});

export const SuggestionsInput = z.object({
  summary: z.string().max(2000).optional(),
  new_categories: z.array(NewCategory).max(10),
  adjustments: z.array(Adjustment).max(30),
  placements: z.array(PlacementInput).max(200).default([]),
});

export type NewCategorySuggestion = z.infer<typeof NewCategory>;
export type AdjustmentSuggestion = z.infer<typeof Adjustment>;

// Instructions served to the scheduled Claude task along with the data, so the task prompt can stay short.
export const AGENT_INSTRUCTIONS = `Step 1, on every run: POST to each URL in refresh_urls, one at a time, with no body and the same Authorization header. Each call fetches or saves one feed mode's daily lists and can take up to 5 minutes, so wait for each response. Do this even when nothing else has changed. If a call fails, retry it once and mention the failure in your reply.

Step 2: You help one researcher tune a personal research feed. The feed has categories. Each category has a description and keywords (used for a TF-IDF taste profile), an optional arXiv API query, and an OpenAlex query.

From the categories and the papers the person liked, uploaded or disliked, suggest:
1. New categories they would probably like, based on themes in their liked papers that no category covers well. Only suggest a category when the liked papers show real evidence for it. Zero is fine.
2. Adjustments to existing categories: keywords to add or remove, a sharper description, or better queries, when the liked and disliked papers show that the current settings miss what they like or include what they dislike. Zero is fine.
3. Placements for the papers listed under self_added. These are papers the person added on their own. Each one should be an example of the category it fits best. Check each current placement; give a placement for every paper whose placement is missing, wrong, or was made automatically ("by": "auto"). Skip papers placed by the person ("by": "you"). Use category_id null when no existing category fits, and in that case cover the paper with a new category that lists its key in example_keys.
Do not repeat a suggestion listed under previous_suggestions unless new evidence supports it.
If last_run is set, no paper has a reacted_at later than last_run.at, and no placement has "by": "auto", nothing has changed: do not post suggestions. Step 1 still applies.

Query syntax:
- arXiv: fields ti:, abs:, all:, cat: (e.g. cat:stat.ML, cat:q-bio.NC); operators AND, OR, ANDNOT; parentheses; quoted phrases like abs:"causal discovery". Use null when arXiv has little on the topic.
- OpenAlex: words, quoted phrases, AND, OR, NOT, parentheses, matched against titles and abstracts. Keep it specific enough that the most-cited results are on topic.

Write short, plain descriptions and reasons. Put titles of the liked papers that support a new category in liked_examples.

POST JSON to the suggestions URL with this shape:
{"summary": string, "new_categories": [{"name", "description", "keywords": [string], "arxiv_query": string|null, "openalex_query": string|null, "groups": [string], "why", "liked_examples": [string], "example_keys": [string]}], "adjustments": [{"category_id", "add_keywords": [string], "remove_keywords": [string], "new_description": string|null, "new_arxiv_query": string|null, "new_openalex_query": string|null, "why"}], "placements": [{"key", "category_id": string|null, "why"}]}
A new category needs an arxiv_query, an openalex_query, or both. Put it in one or two of the groups listed under groups, by id (the feed filters by group). Use an empty list only when no group fits.
Placements take effect right away. New categories and adjustments wait for the person to accept them. Posting replaces any suggestions the person has not yet accepted or dismissed.`;

export async function agentContext() {
  const [cats, rated, placements] = await Promise.all([getCategories(), getRated(), getPlacements()]);
  await fillTopics(rated.filter((r) => r.value >= 0));
  const paper = (p: Paper & { value: number; via: string; reactedAt: string }) => ({
    title: p.title,
    year: p.year,
    venue: p.venue,
    url: p.url,
    added_via: p.via,
    reacted_at: p.reactedAt,
    topics: (p.topics ?? []).map((t) => t.name),
    abstract: (p.abstract ?? "").slice(0, 900),
  });
  const previous = await q<{ kind: string; payload: unknown; status: string }>(
    `SELECT kind, payload, status FROM $S.suggestions WHERE status IN ('applied', 'dismissed') ORDER BY id DESC LIMIT 40`,
  );
  return {
    instructions: AGENT_INSTRUCTIONS,
    last_run: await lastAgentRun(),
    groups: GROUPS,
    categories: cats.map((c) => ({
      id: c.id,
      name: c.name,
      enabled: c.enabled,
      description: c.description,
      keywords: c.keywords,
      arxiv: c.arxiv,
      openalex: c.openalex,
      groups: c.groups,
    })),
    self_added: rated
      .filter((r) => r.value >= 0 && r.via !== "feed")
      .slice(0, 150)
      .map((r) => {
        const pl = placements.get(r.key);
        return { key: r.key, ...paper(r), placement: pl ? { category_id: pl.category, by: pl.by, why: pl.why } : null };
      }),
    liked_from_feed: rated.filter((r) => r.value >= 0 && r.via === "feed").slice(0, 150).map(paper),
    disliked: rated.filter((r) => r.value < 0).slice(0, 80).map((p) => ({ title: p.title, topics: (p.topics ?? []).map((t) => t.name) })),
    previous_suggestions: previous,
  };
}

export async function storeSuggestions(input: z.infer<typeof SuggestionsInput>) {
  const known = new Set((await getCategories()).map((c) => c.id));
  const placements = await getPlacements();
  let placed = 0;
  for (const p of input.placements) {
    if (placements.get(p.key)?.by === "you") continue;
    if (p.category_id && !known.has(p.category_id)) continue;
    await setPlacement(p.key, p.category_id, "claude", p.why);
    placed++;
  }
  await q(`UPDATE $S.suggestions SET status = 'replaced' WHERE status = 'open'`);
  let n = 0;
  for (const c of input.new_categories) {
    if (c.arxiv_query && !parseArxivQuery(c.arxiv_query)) c.arxiv_query = null;
    if (!c.arxiv_query && !c.openalex_query && !c.topic_id) continue;
    c.groups = c.groups.filter((g) => GROUPS.some((x) => x.id === g));
    await q(`INSERT INTO $S.suggestions (kind, payload) VALUES ('new', $1)`, [JSON.stringify(c)]);
    n++;
  }
  for (const a of input.adjustments) {
    if (!known.has(a.category_id)) continue;
    await q(`INSERT INTO $S.suggestions (kind, payload) VALUES ('adjust', $1)`, [JSON.stringify(a)]);
    n++;
  }
  await q(
    `INSERT INTO $S.meta (key, value) VALUES ('last_agent_run', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [JSON.stringify({ at: new Date().toISOString(), summary: input.summary ?? null, count: n, placed })],
  );
  return { suggestions: n, placed };
}

export type StoredSuggestion =
  | { id: number; kind: "new"; payload: NewCategorySuggestion; created_at: string }
  | { id: number; kind: "adjust"; payload: AdjustmentSuggestion; created_at: string };

export async function openSuggestions(): Promise<StoredSuggestion[]> {
  return q<StoredSuggestion>(`SELECT id, kind, payload, created_at FROM $S.suggestions WHERE status = 'open' ORDER BY id`);
}

export type AgentRun = { at: string; summary: string | null; count: number; placed?: number };

export async function lastAgentRun(): Promise<AgentRun | null> {
  const rows = await q<{ value: AgentRun }>(
    `SELECT value FROM $S.meta WHERE key = 'last_agent_run'`,
  );
  return rows[0]?.value ?? null;
}

export function slugify(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "category";
}

export function applyAdjustment(c: Category, a: AdjustmentSuggestion): Category {
  const remove = new Set(a.remove_keywords.map((k) => k.toLowerCase()));
  const keywords = [...c.keywords.filter((k) => !remove.has(k.toLowerCase()))];
  for (const k of a.add_keywords) if (!keywords.some((x) => x.toLowerCase() === k.toLowerCase())) keywords.push(k);
  return {
    ...c,
    keywords,
    description: a.new_description ?? c.description,
    arxiv: a.new_arxiv_query ?? c.arxiv,
    openalex: a.new_openalex_query ?? c.openalex,
  };
}
