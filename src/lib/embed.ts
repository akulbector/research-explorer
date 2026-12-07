import { q } from "./db";
import type { Category, Paper } from "./types";

// Voyage AI text embeddings, used to match papers to categories.
// Tested on 102 papers from New, labelled by hand: cosine between a paper (input_type "document")
// and its category's text (input_type "query") separated on-topic from off-topic papers with AUC 0.96,
// against 0.82 for the TF-IDF category similarity. At a cutoff of 0.42 it kept 53 of 55 on-topic papers
// and dropped 40 of 47 off-topic ones.
export const MODEL = "voyage-4-lite";
export const MIN_SIMILARITY = 0.42;

const URL = "https://api.voyageai.com/v1/embeddings";
const BATCH = 128;

export function enabled() {
  return !!process.env.VOYAGE_API_KEY;
}

export function categoryText(c: Category) {
  return `${c.name}. ${c.description} Keywords: ${c.keywords.join(", ")}`;
}

export function paperText(p: Pick<Paper, "title" | "abstract">) {
  return `${p.title}. ${p.abstract ?? ""}`.slice(0, 4000);
}

function hash(s: string) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0).toString(36);
}

const encode = (v: number[]) => Buffer.from(new Float32Array(v).buffer).toString("base64");
const decode = (s: string) => {
  const b = Buffer.from(s, "base64");
  return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
};

async function call(input: string[], inputType: "query" | "document", deadline: number): Promise<number[][]> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(URL, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.VOYAGE_API_KEY}` },
      body: JSON.stringify({ model: MODEL, input, input_type: inputType }),
    });
    if (res.ok) {
      const json = (await res.json()) as { data: { embedding: number[]; index: number }[] };
      const out: number[][] = new Array(input.length);
      for (const d of json.data) out[d.index] = d.embedding;
      return out;
    }
    const wait = Math.min(30_000, Number(res.headers.get("retry-after")) * 1000 || 2000 * 2 ** attempt);
    if ((res.status === 429 || res.status >= 500) && attempt < 5 && Date.now() + wait < deadline) {
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    throw new Error(`Voyage ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
}

// Returns a vector for each id, embedding and storing the ones not stored yet. Stored rows are keyed by
// the text's hash, so a changed text gets a new vector. Ids whose embedding failed or ran past the
// deadline are missing from the result; the error goes to onError.
async function vectors(
  items: { id: string; text: string }[],
  inputType: "query" | "document",
  deadline: number,
  onError: (e: unknown) => void,
): Promise<Map<string, Float32Array>> {
  const keyOf = (it: { text: string }) => `${MODEL}:${inputType}:${hash(it.text)}`;
  const keys = [...new Set(items.map(keyOf))];
  const stored = new Map<string, Float32Array>();
  for (let i = 0; i < keys.length; i += 500) {
    const rows = await q<{ key: string; vec: string }>(`SELECT key, vec FROM $S.embeddings WHERE key = ANY($1)`, [keys.slice(i, i + 500)]);
    for (const r of rows) stored.set(r.key, decode(r.vec));
  }
  const missing = new Map<string, string>();
  for (const it of items) if (!stored.has(keyOf(it))) missing.set(keyOf(it), it.text);
  const todo = [...missing];
  try {
    for (let i = 0; i < todo.length; i += BATCH) {
      if (Date.now() > deadline) throw new Error("Voyage embedding ran out of time; the rest will be embedded on the next load");
      const batch = todo.slice(i, i + BATCH);
      const vecs = await call(
        batch.map(([, t]) => t),
        inputType,
        deadline,
      );
      const enc = vecs.map(encode);
      await q(
        `INSERT INTO $S.embeddings (key, vec) SELECT * FROM unnest($1::text[], $2::text[]) ON CONFLICT (key) DO NOTHING`,
        [batch.map(([k]) => k), enc],
      );
      batch.forEach(([k], j) => stored.set(k, decode(enc[j])));
    }
  } catch (e) {
    onError(e);
  }
  const out = new Map<string, Float32Array>();
  for (const it of items) {
    const v = stored.get(keyOf(it));
    if (v) out.set(it.id, v);
  }
  return out;
}

function dot(a: Float32Array, b: Float32Array) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export type Match = { category: string; sim: number };

/**
 * For each paper, the closest category among those allowed for it (all categories when allowedFor
 * gives nothing), by cosine between Voyage embeddings. Papers that could not be embedded are left out.
 * Returns null when there is no API key or the categories could not be embedded.
 */
export async function matchCategories(
  cats: Category[],
  papers: Paper[],
  onError: (e: unknown) => void,
  allowedFor?: (p: Paper) => Set<string> | undefined,
  budgetMs = 90_000,
): Promise<Map<string, Match> | null> {
  if (!enabled() || !cats.length) return null;
  const deadline = Date.now() + budgetMs;
  let catVecs: Map<string, Float32Array>;
  try {
    catVecs = await vectors(cats.map((c) => ({ id: c.id, text: categoryText(c) })), "query", deadline, onError);
  } catch (e) {
    onError(e);
    return null;
  }
  if (!catVecs.size) return null;
  let paperVecs: Map<string, Float32Array>;
  try {
    paperVecs = await vectors(papers.filter((p) => p.title).map((p) => ({ id: p.key, text: paperText(p) })), "document", deadline, onError);
  } catch (e) {
    onError(e);
    return null;
  }
  const out = new Map<string, Match>();
  for (const p of papers) {
    const v = paperVecs.get(p.key);
    if (!v) continue;
    const allowed = allowedFor?.(p);
    let best: Match | null = null;
    for (const c of cats) {
      if (allowed && !allowed.has(c.id)) continue;
      const cv = catVecs.get(c.id);
      if (!cv) continue;
      const s = dot(v, cv); // Voyage vectors are unit length.
      if (!best || s > best.sim) best = { category: c.id, sim: s };
    }
    if (best) out.set(p.key, best);
  }
  return out;
}
