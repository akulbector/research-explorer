import { getCategories, getPlacements, getRated, q, setPlacement, type Placement } from "./db";
import { matchCategories, MIN_SIMILARITY } from "./embed";
import { buildProfile, scorePaper } from "./taste";
import type { Paper } from "./types";

// Without Voyage embeddings: TF-IDF cosine between a paper and a category profile. Measured on known papers: correct
// categories scored 0.07-0.18 and at least 2.5x the runner-up; unrelated papers stayed under 0.05.
const PLACE_SURE = 0.12;
const PLACE_MIN = 0.06;
const PLACE_MARGIN = 1.5;

// Put a paper the user added into its closest category as an example of that category.
// If nothing is close, leave it unplaced and suggest a new category from its OpenAlex topic.
export async function placePaper(p: Paper): Promise<Placement> {
  const [cats, rated, placements] = await Promise.all([getCategories(true), getRated(), getPlacements()]);
  const existing = placements.get(p.key);
  if (existing && existing.by !== "auto") return existing;
  const others = rated.filter((r) => r.key !== p.key);
  placements.delete(p.key);
  // Voyage embeddings when available: place the paper in its closest category if it is close enough.
  const m = (await matchCategories(cats, [p], (e) => console.warn("Voyage embeddings failed:", e)))?.get(p.key);
  if (m) {
    const best = cats.find((c) => c.id === m.category)!;
    if (m.sim >= MIN_SIMILARITY) {
      const why = `Closest category (embedding similarity ${m.sim.toFixed(2)})`;
      await setPlacement(p.key, best.id, "auto", why);
      return { category: best.id, by: "auto", why };
    }
    const why = `No category is close. The nearest is ${best.name} (embedding similarity ${m.sim.toFixed(2)}).`;
    await setPlacement(p.key, null, "auto", why);
    await suggestFromTopic(p, cats.flatMap((c) => c.openalexTopics));
    return { category: null, by: "auto", why };
  }
  const profile = buildProfile(cats, others, [p], placements);
  const sims = cats
    .map((c) => ({ c, s: scorePaper(profile, p, new Set([c.id])).catSim }))
    .sort((a, b) => b.s - a.s);
  const best = sims[0]?.c;
  const top = sims[0]?.s ?? 0;
  const second = sims[1]?.s ?? 0;
  if (best && (top >= PLACE_SURE || (top >= PLACE_MIN && top >= PLACE_MARGIN * second))) {
    const why = `Closest category (similarity ${top.toFixed(2)}; next best ${second.toFixed(2)})`;
    await setPlacement(p.key, best.id, "auto", why);
    return { category: best.id, by: "auto", why };
  }
  const why = best
    ? `No category is close. The nearest is ${best.name} (similarity ${top.toFixed(2)}).`
    : "No category is close.";
  await setPlacement(p.key, null, "auto", why);
  await suggestFromTopic(p, cats.flatMap((c) => c.openalexTopics));
  return { category: null, by: "auto", why };
}

async function suggestFromTopic(p: Paper, coveredTopics: string[]) {
  const t = p.topics?.find((x) => !coveredTopics.includes(x.id));
  if (!t) return;
  const open = await q<{ id: number; payload: { topic_id?: string; example_keys?: string[]; liked_examples?: string[] } }>(
    `SELECT id, payload FROM $S.suggestions WHERE status = 'open' AND kind = 'new'`,
  );
  const same = open.find((s) => s.payload.topic_id === t.id);
  if (same) {
    const payload = {
      ...same.payload,
      example_keys: [...new Set([...(same.payload.example_keys ?? []), p.key])],
      liked_examples: [...new Set([...(same.payload.liked_examples ?? []), p.title])],
    };
    await q(`UPDATE $S.suggestions SET payload = $1 WHERE id = $2`, [JSON.stringify(payload), same.id]);
    return;
  }
  const payload = {
    name: t.name,
    description: `Papers in the OpenAlex topic "${t.name}"${t.subfield ? ` (${t.subfield})` : ""}.`,
    keywords: t.name.toLowerCase().split(/\s+and\s+|,\s*/).filter((k) => k.length > 2),
    arxiv_query: null,
    openalex_query: null,
    topic_id: t.id,
    why: `"${p.title}" did not fit any category. This is its main OpenAlex topic.`,
    liked_examples: [p.title],
    example_keys: [p.key],
  };
  await q(`INSERT INTO $S.suggestions (kind, payload) VALUES ('new', $1)`, [JSON.stringify(payload)]);
}
