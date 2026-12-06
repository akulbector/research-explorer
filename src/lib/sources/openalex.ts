import { cleanTitle, type Paper, type Topic } from "../types";

const BASE = "https://api.openalex.org";

export class BudgetError extends Error {}

type Work = {
  id: string;
  doi?: string | null;
  title?: string | null;
  display_name?: string | null;
  publication_year?: number;
  publication_date?: string;
  cited_by_count?: number;
  fwci?: number | null;
  type?: string;
  abstract_inverted_index?: Record<string, number[]> | null;
  authorships?: { author: { display_name: string } }[];
  primary_location?: {
    landing_page_url?: string | null;
    pdf_url?: string | null;
    source?: { display_name?: string } | null;
  } | null;
  best_oa_location?: { pdf_url?: string | null } | null;
  ids?: { doi?: string; pmid?: string };
  topics?: { id: string; display_name: string; subfield?: { display_name: string }; field?: { display_name: string } }[];
  counts_by_year?: { year: number; cited_by_count: number }[];
  locations?: { landing_page_url?: string | null }[];
};

export const WORK_FIELDS = [
  "id",
  "doi",
  "title",
  "publication_year",
  "publication_date",
  "cited_by_count",
  "fwci",
  "type",
  "abstract_inverted_index",
  "authorships",
  "primary_location",
  "best_oa_location",
  "topics",
  "counts_by_year",
  "locations",
].join(",");

function withKey(url: URL) {
  if (process.env.OPENALEX_API_KEY) url.searchParams.set("api_key", process.env.OPENALEX_API_KEY);
  return url;
}

async function get(path: string, params: Record<string, string>) {
  const url = withKey(new URL(BASE + path));
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (res.status === 429 || res.status === 402) {
    throw new BudgetError(
      process.env.OPENALEX_API_KEY
        ? "OpenAlex daily budget used up. It resets at midnight UTC."
        : "OpenAlex refused the request because no API key is set and the shared free budget is used up. Add OPENALEX_API_KEY.",
    );
  }
  if (!res.ok) throw new Error(`OpenAlex returned ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

function abstractFrom(inv?: Record<string, number[]> | null) {
  if (!inv) return undefined;
  const words: string[] = [];
  for (const [w, positions] of Object.entries(inv)) for (const p of positions) words[p] = w;
  return words.join(" ").replace(/\s+/g, " ").trim() || undefined;
}

function arxivFrom(w: Work) {
  const doi = w.doi?.toLowerCase() ?? "";
  const m = doi.match(/10\.48550\/arxiv\.(.+)$/);
  if (m) return m[1];
  for (const l of w.locations ?? []) {
    const mm = l.landing_page_url?.match(/arxiv\.org\/abs\/(\d{4}\.\d{4,5})/);
    if (mm) return mm[1];
  }
  return undefined;
}

export function workToPaper(w: Work): Paper {
  const doi = w.doi ? w.doi.replace(/^https?:\/\/doi\.org\//i, "").toLowerCase() : undefined;
  const arxiv = arxivFrom(w);
  const oaId = w.id.replace("https://openalex.org/", "");
  const year = w.publication_year;
  const age = year ? Math.max(0.5, new Date().getFullYear() + new Date().getMonth() / 12 - year) : undefined;
  const topics: Topic[] = (w.topics ?? []).map((t) => ({
    id: t.id.replace("https://openalex.org/", ""),
    name: t.display_name,
    subfield: t.subfield?.display_name,
    field: t.field?.display_name,
  }));
  return {
    key: arxiv ? `arxiv:${arxiv}` : doi ? `doi:${doi}` : `openalex:${oaId}`,
    title: cleanTitle((w.title ?? w.display_name ?? "").replace(/<[^>]+>/g, "")),
    abstract: abstractFrom(w.abstract_inverted_index),
    authors: (w.authorships ?? []).slice(0, 12).map((a) => a.author.display_name),
    year,
    date: w.publication_date,
    url: arxiv ? `https://arxiv.org/abs/${arxiv}` : w.doi || w.primary_location?.landing_page_url || `https://openalex.org/${oaId}`,
    pdfUrl: w.best_oa_location?.pdf_url ?? w.primary_location?.pdf_url ?? undefined,
    venue: w.primary_location?.source?.display_name ?? undefined,
    arxiv,
    doi,
    openalex: oaId,
    citations: w.cited_by_count,
    citationsPerYear: w.cited_by_count !== undefined && age ? w.cited_by_count / age : undefined,
    fwci: w.fwci ?? undefined,
    topics,
    source: "openalex",
  };
}

export type WorksQuery = {
  search?: string | null;
  topics?: string[];
  filters?: string[];
  sort?: string;
  perPage?: number;
  sample?: number;
  seed?: number;
};

const TYPES = "type:article|preprint|review|book-chapter|book|dissertation|report";

export async function works(qy: WorksQuery): Promise<Paper[]> {
  const filters = [TYPES, ...(qy.filters ?? [])];
  if (qy.topics?.length) filters.push(`topics.id:${qy.topics.join("|")}`);
  else if (qy.search) filters.push(`title_and_abstract.search:${qy.search.replaceAll(",", " ")}`);
  else throw new Error("Category has no OpenAlex query or topics");
  const params: Record<string, string> = {
    filter: filters.join(","),
    per_page: String(qy.perPage ?? 50),
    select: WORK_FIELDS,
  };
  if (qy.sample) {
    params.sample = String(qy.sample);
    params.seed = String(qy.seed ?? 1);
  } else if (qy.sort) params.sort = qy.sort;
  const data = await get("/works", params);
  return (data.results as Work[]).filter((w) => w.title).map(workToPaper);
}

// Single-record lookups are free on OpenAlex.
export async function workById(id: string): Promise<Paper | null> {
  try {
    const data = await get(`/works/${id}`, { select: WORK_FIELDS });
    return workToPaper(data as Work);
  } catch (e) {
    if (e instanceof BudgetError) throw e;
    return null;
  }
}

export async function searchTopics(query: string) {
  const data = await get("/topics", { search: query, per_page: "5" });
  return (data.results as { id: string; display_name: string; works_count: number; subfield?: { display_name: string } }[]).map(
    (t) => ({ id: t.id.replace("https://openalex.org/", ""), name: t.display_name, works: t.works_count, subfield: t.subfield?.display_name }),
  );
}
