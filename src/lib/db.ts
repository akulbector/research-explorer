import { groupsOf } from "./groups";
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { DEFAULT_CATEGORIES } from "./defaults";
import { cleanTitle, type Category, type Paper } from "./types";

export const schema =
  process.env.DB_SCHEMA ||
  (process.env.VERCEL_ENV === "production"
    ? "research_explorer"
    : process.env.VERCEL_ENV === "preview"
      ? "research_explorer_preview"
      : "research_explorer_dev");

type SQL = NeonQueryFunction<false, false>;
const g = globalThis as typeof globalThis & { reSql?: SQL; reSchema?: Promise<unknown> };

export async function db(): Promise<SQL> {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const sql = (g.reSql ??= neon(url));
  if (!g.reSchema) {
    const s = schema;
    const statements = [
      `SELECT pg_advisory_xact_lock(hashtext('${s}:v1'))`,
      `CREATE SCHEMA IF NOT EXISTS ${s}`,
      `CREATE TABLE IF NOT EXISTS ${s}.categories (
         id text PRIMARY KEY,
         data jsonb NOT NULL,
         position int NOT NULL DEFAULT 0
       )`,
      `CREATE TABLE IF NOT EXISTS ${s}.papers (
         key text PRIMARY KEY,
         data jsonb NOT NULL,
         updated_at timestamptz NOT NULL DEFAULT now()
       )`,
      `CREATE TABLE IF NOT EXISTS ${s}.reactions (
         key text PRIMARY KEY,
         value smallint NOT NULL,
         via text NOT NULL DEFAULT 'feed',
         created_at timestamptz NOT NULL DEFAULT now()
       )`,
      `CREATE TABLE IF NOT EXISTS ${s}.cache (
         key text PRIMARY KEY,
         value jsonb NOT NULL,
         expires timestamptz NOT NULL
       )`,
      `CREATE TABLE IF NOT EXISTS ${s}.suggestions (
         id serial PRIMARY KEY,
         kind text NOT NULL,
         payload jsonb NOT NULL,
         status text NOT NULL DEFAULT 'open',
         created_at timestamptz NOT NULL DEFAULT now()
       )`,
      `CREATE TABLE IF NOT EXISTS ${s}.placements (
         key text PRIMARY KEY,
         category text,
         by text NOT NULL,
         why text,
         updated_at timestamptz NOT NULL DEFAULT now()
       )`,
      `CREATE TABLE IF NOT EXISTS ${s}.meta (
         key text PRIMARY KEY,
         value jsonb NOT NULL
       )`,
      `CREATE TABLE IF NOT EXISTS ${s}.embeddings (
         key text PRIMARY KEY,
         vec text NOT NULL,
         created_at timestamptz NOT NULL DEFAULT now()
       )`,
    ];
    g.reSchema = sql
      .transaction(statements.map((q) => sql.query(q)))
      .then(() => seedCategories(sql))
      .catch((e) => {
        g.reSchema = undefined;
        throw e;
      });
  }
  await g.reSchema;
  return sql;
}

async function seedCategories(sql: SQL) {
  const rows = (await sql.query(`SELECT value FROM ${schema}.meta WHERE key = 'seeded'`)) as { value: unknown }[];
  if (rows.length) return;
  for (const c of DEFAULT_CATEGORIES) {
    await sql.query(
      `INSERT INTO ${schema}.categories (id, data, position) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
      [c.id, JSON.stringify(c), c.position],
    );
  }
  await sql.query(`INSERT INTO ${schema}.meta (key, value) VALUES ('seeded', 'true') ON CONFLICT DO NOTHING`);
}

export async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const sql = await db();
  return (await sql.query(text.replaceAll("$S", schema), params)) as T[];
}

export async function getCategories(onlyEnabled = false): Promise<Category[]> {
  const rows = await q<{ data: Category; position: number }>(`SELECT data, position FROM $S.categories ORDER BY position, id`);
  const cats = rows.map((r) => ({ ...r.data, position: r.position, openalexTopics: r.data.openalexTopics ?? [], groups: groupsOf(r.data) }));
  return onlyEnabled ? cats.filter((c) => c.enabled) : cats;
}

export async function saveCategory(c: Category) {
  await q(
    `INSERT INTO $S.categories (id, data, position) VALUES ($1, $2, $3)
     ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, position = EXCLUDED.position`,
    [c.id, JSON.stringify(c), c.position],
  );
}

export async function deleteCategory(id: string) {
  await q(`DELETE FROM $S.categories WHERE id = $1`, [id]);
  await q(`UPDATE $S.placements SET category = NULL, by = 'auto', why = 'Its category was deleted' WHERE category = $1`, [id]);
}

function slimPaper(p: Paper): Paper {
  const { score: _s, hf: _h, bsky: _b, similarTo: _sim, seeds: _seeds, ...rest } = p;
  void _s; void _h; void _b; void _sim; void _seeds;
  return rest;
}

export async function upsertPaper(p: Paper) {
  await q(
    `INSERT INTO $S.papers (key, data) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET data = $S.papers.data || EXCLUDED.data, updated_at = now()`,
    [p.key, JSON.stringify(slimPaper(p))],
  );
}

export async function setReaction(key: string, value: number, via = "feed") {
  await q(
    `INSERT INTO $S.reactions (key, value, via) VALUES ($1, $2, $3)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, via = CASE WHEN $S.reactions.via = 'feed' THEN EXCLUDED.via ELSE $S.reactions.via END, created_at = now()`,
    [key, value, via],
  );
}

export async function clearReaction(key: string) {
  await q(`DELETE FROM $S.reactions WHERE key = $1`, [key]);
  await q(`DELETE FROM $S.placements WHERE key = $1`, [key]);
}

export type Rated = Paper & { value: number; via: string; reactedAt: string };

export async function getRated(): Promise<Rated[]> {
  const rows = await q<{ data: Paper; value: number; via: string; created_at: string }>(
    `SELECT p.data, r.value, r.via, r.created_at FROM $S.reactions r JOIN $S.papers p ON p.key = r.key ORDER BY r.created_at DESC`,
  );
  return rows.map((r) => ({ ...r.data, title: cleanTitle(r.data.title), value: r.value, via: r.via, reactedAt: r.created_at }));
}

export async function getReactionKeys(): Promise<Set<string>> {
  const rows = await q<{ key: string }>(`SELECT key FROM $S.reactions`);
  return new Set(rows.map((r) => r.key));
}

export async function getCache<T>(key: string): Promise<T | null> {
  const rows = await q<{ value: T }>(`SELECT value FROM $S.cache WHERE key = $1 AND expires > now()`, [key]);
  return rows.length ? rows[0].value : null;
}

export async function putCache(key: string, value: unknown, ttlSeconds: number) {
  await q(
    `INSERT INTO $S.cache (key, value, expires) VALUES ($1, $2, now() + ($3 || ' seconds')::interval)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, expires = EXCLUDED.expires`,
    [key, JSON.stringify(value), String(ttlSeconds)],
  );
  if (Math.random() < 0.05) await q(`DELETE FROM $S.cache WHERE expires < now() - interval '1 day'`);
}

export async function cached<T>(key: string, ttlSeconds: number, fn: () => Promise<T>): Promise<T> {
  const hit = await getCache<T>(key);
  if (hit !== null) return hit;
  const value = await fn();
  await putCache(key, value, ttlSeconds);
  return value;
}

export type Placement = { category: string | null; by: "auto" | "claude" | "you"; why: string | null };

export async function getPlacements(): Promise<Map<string, Placement>> {
  const rows = await q<{ key: string; category: string | null; by: Placement["by"]; why: string | null }>(
    `SELECT key, category, by, why FROM $S.placements`,
  );
  return new Map(rows.map((r) => [r.key, { category: r.category, by: r.by, why: r.why }]));
}

export async function setPlacement(key: string, category: string | null, by: Placement["by"], why: string | null = null) {
  await q(
    `INSERT INTO $S.placements (key, category, by, why) VALUES ($1, $2, $3, $4)
     ON CONFLICT (key) DO UPDATE SET category = EXCLUDED.category, by = EXCLUDED.by, why = EXCLUDED.why, updated_at = now()`,
    [key, category, by, why],
  );
}
