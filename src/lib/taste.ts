import type { Category, Paper } from "./types";
import type { Placement, Rated } from "./db";

const STOP = new Set(
  (
    "a an the and or of in on for to with by from at as is are was were be been this that these those we our us it its " +
    "their they which using use used based via new show shows study paper results result approach method methods model models " +
    "propose proposed present also can may such than more most into over under between both each other two one not no but " +
    "has have had however while when where how what our here there data analysis provide provides well"
  ).split(" "),
);

function stem(w: string) {
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("is") && !w.endsWith("us")) return w.slice(0, -1);
  return w;
}

export function tokens(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w))
    .map(stem);
  const out = [...words];
  for (let i = 0; i + 1 < words.length; i++) out.push(`${words[i]}_${words[i + 1]}`);
  return out;
}

type Vec = Map<string, number>;

function tf(text: string): Vec {
  const v: Vec = new Map();
  for (const t of tokens(text)) v.set(t, (v.get(t) ?? 0) + 1);
  return v;
}

function cosine(a: Vec, b: Vec) {
  let dot = 0;
  const [small, big] = a.size < b.size ? [a, b] : [b, a];
  for (const [k, x] of small) {
    const y = big.get(k);
    if (y) dot += x * y;
  }
  return dot;
}

function normalize(v: Vec): Vec {
  let n = 0;
  for (const x of v.values()) n += x * x;
  n = Math.sqrt(n) || 1;
  for (const [k, x] of v) v.set(k, x / n);
  return v;
}

function add(into: Vec, v: Vec, w = 1) {
  for (const [k, x] of v) into.set(k, (into.get(k) ?? 0) + w * x);
}

export function paperText(p: Pick<Paper, "title" | "abstract" | "topics">) {
  // Title counts twice: it is the densest description of the paper.
  return `${p.title} ${p.title} ${p.abstract ?? ""} ${(p.topics ?? []).map((t) => t.name).join(" ")}`;
}

function categoryText(c: Category) {
  return `${c.name} ${c.description} ${c.keywords.join(" ")} ${c.keywords.join(" ")}`;
}

export type Profile = {
  vec: (text: string) => Vec;
  categories: { id: string; name: string; v: Vec }[];
  liked: { key: string; title: string; v: Vec }[];
  likedCentroid: Vec | null;
  dislikedCentroid: Vec | null;
};

// TF-IDF profile. IDF comes from the candidate pool plus the profile documents, so it adapts
// to whatever set of papers is being ranked.
export function buildProfile(categories: Category[], rated: Rated[], pool: Paper[], placements?: Map<string, Placement>): Profile {
  const docs = [...pool.map(paperText), ...categories.map(categoryText), ...rated.map(paperText)];
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(tokens(d))) df.set(t, (df.get(t) ?? 0) + 1);
  const N = docs.length;
  const idf = (t: string) => Math.log((N + 1) / ((df.get(t) ?? 0) + 1)) + 1;
  const vec = (text: string) => {
    const v = tf(text);
    for (const [k, x] of v) v.set(k, (1 + Math.log(x)) * idf(k));
    return normalize(v);
  };

  // Already read (value 0) counts as an upvote.
  const liked = rated.filter((r) => r.value >= 0).map((r) => ({ key: r.key, title: r.title, v: vec(paperText(r)) }));
  const disliked = rated.filter((r) => r.value < 0).map((r) => vec(paperText(r)));

  const base = categories.map((c) => vec(categoryText(c)));
  const cats = categories.map((c, i) => ({ id: c.id, name: c.name, v: new Map(base[i]) as Vec }));
  // A paper placed in a category is an example of it and counts fully toward its profile.
  // Other liked papers pull the profile of their closest category toward them, more weakly.
  const index = new Map(categories.map((c, i) => [c.id, i]));
  for (const l of liked) {
    const placed = placements?.get(l.key);
    if (placed) {
      const i = placed.category ? index.get(placed.category) : undefined;
      if (i !== undefined) add(cats[i].v, l.v, 1);
      continue;
    }
    let best = -1;
    let bestS = 0.05;
    base.forEach((b, i) => {
      const s = cosine(b, l.v);
      if (s > bestS) {
        bestS = s;
        best = i;
      }
    });
    if (best >= 0) add(cats[best].v, l.v, 0.5);
  }
  for (const c of cats) normalize(c.v);

  const centroid = (vs: Vec[]) => {
    if (!vs.length) return null;
    const c: Vec = new Map();
    for (const v of vs) add(c, v);
    return normalize(c);
  };

  return { vec, categories: cats, liked, likedCentroid: centroid(liked.map((l) => l.v)), dislikedCentroid: centroid(disliked) };
}

export type Scored = { score: number; category?: string; similarTo?: string; catSim: number; likeSim: number };

export function scorePaper(profile: Profile, p: Paper, allowed?: Set<string>): Scored {
  const v = profile.vec(paperText(p));
  let bestCat: string | undefined;
  let catSim = 0;
  for (const c of profile.categories) {
    if (allowed && !allowed.has(c.id)) continue;
    const s = cosine(v, c.v);
    if (s > catSim) {
      catSim = s;
      bestCat = c.id;
    }
  }
  let likeSim = 0;
  let similarTo: string | undefined;
  for (const l of profile.liked) {
    if (l.key === p.key) continue;
    const s = cosine(v, l.v);
    if (s > likeSim) {
      likeSim = s;
      similarTo = l.title;
    }
  }
  const centroidSim = profile.likedCentroid ? cosine(v, profile.likedCentroid) : 0;
  const dislikeSim = profile.dislikedCentroid ? cosine(v, profile.dislikedCentroid) : 0;
  const score = catSim + 0.6 * likeSim + 0.4 * centroidSim - 0.6 * dislikeSim;
  return { score, category: bestCat, similarTo: likeSim > 0.12 ? similarTo : undefined, catSim, likeSim };
}

export function seededRandom(seed: string) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
