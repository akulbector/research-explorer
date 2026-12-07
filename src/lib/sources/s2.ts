import { cleanTitle, type Paper } from "../types";

const BASE = "https://api.semanticscholar.org";
const FIELDS = "paperId,title,abstract,year,publicationDate,authors,venue,externalIds,citationCount,url,openAccessPdf";
const EDGE_FIELDS = "paperId,title,abstract,year,publicationDate,authors,venue,externalIds,citationCount,url";

type S2Paper = {
  paperId: string | null;
  title?: string | null;
  abstract?: string | null;
  year?: number | null;
  publicationDate?: string | null;
  authors?: { name: string }[];
  venue?: string | null;
  externalIds?: Record<string, string | number> | null;
  citationCount?: number | null;
  url?: string | null;
  openAccessPdf?: { url?: string | null } | null;
};

let lastCall = 0;

async function s2(path: string, init?: RequestInit, attempt = 0): Promise<unknown> {
  // Keep to about one request per second, the limit for a free key.
  const wait = lastCall + 1050 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall = Date.now();
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (process.env.S2_API_KEY) headers["x-api-key"] = process.env.S2_API_KEY;
  const res = await fetch(BASE + path, { ...init, headers, signal: AbortSignal.timeout(30_000) });
  if (res.status === 429 && attempt < 3) {
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    return s2(path, init, attempt + 1);
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Semantic Scholar returned ${res.status}${res.status === 429 ? " (rate limited; add S2_API_KEY)" : ""}`);
  return res.json();
}

export function s2ToPaper(p: S2Paper): Paper | null {
  if (!p?.paperId || !p.title) return null;
  const ext = p.externalIds ?? {};
  const arxiv = ext.ArXiv ? String(ext.ArXiv) : undefined;
  const doi = ext.DOI && !String(ext.DOI).toLowerCase().startsWith("10.48550/arxiv") ? String(ext.DOI).toLowerCase() : undefined;
  const year = p.year ?? undefined;
  const age = year ? Math.max(0.5, new Date().getFullYear() + new Date().getMonth() / 12 - year) : undefined;
  return {
    key: arxiv ? `arxiv:${arxiv}` : doi ? `doi:${doi}` : `s2:${p.paperId}`,
    title: cleanTitle(p.title),
    abstract: p.abstract ?? undefined,
    authors: (p.authors ?? []).slice(0, 12).map((a) => a.name),
    year,
    date: p.publicationDate ?? undefined,
    url: arxiv ? `https://arxiv.org/abs/${arxiv}` : doi ? `https://doi.org/${doi}` : (p.url ?? undefined),
    pdfUrl: p.openAccessPdf?.url || (arxiv ? `https://arxiv.org/pdf/${arxiv}` : undefined),
    venue: p.venue || undefined,
    arxiv,
    doi,
    s2: p.paperId,
    citations: p.citationCount ?? undefined,
    citationsPerYear: p.citationCount != null && age ? p.citationCount / age : undefined,
    source: "s2",
  };
}

// Accepts "arXiv:1234.5678", "DOI:10.x/y", "PMID:123", or a bare S2 paper id.
export function s2Id(p: Pick<Paper, "s2" | "arxiv" | "doi">): string | null {
  if (p.s2) return p.s2;
  if (p.arxiv) return `arXiv:${p.arxiv}`;
  if (p.doi) return `DOI:${p.doi}`;
  return null;
}

/** Semantic Scholar id for a paper key such as "arxiv:2401.00001", "doi:10.1/x" or "s2:abc". Other keys have none. */
export function s2IdFromKey(key: string): string | null {
  const [kind, ...rest] = key.split(":");
  const v = rest.join(":");
  if (!v) return null;
  if (kind === "arxiv") return `arXiv:${v}`;
  if (kind === "doi") return `DOI:${v}`;
  if (kind === "s2") return v;
  return null;
}

export async function s2Paper(id: string): Promise<Paper | null> {
  const data = (await s2(`/graph/v1/paper/${encodeURIComponent(id)}?fields=${FIELDS}`)) as S2Paper | null;
  return data ? s2ToPaper(data) : null;
}

export async function s2Match(title: string): Promise<Paper | null> {
  const data = (await s2(`/graph/v1/paper/search/match?query=${encodeURIComponent(title.slice(0, 300))}&fields=${FIELDS}`)) as {
    data?: (S2Paper & { matchScore?: number })[];
  } | null;
  const hit = data?.data?.[0];
  return hit ? s2ToPaper(hit) : null;
}

export async function s2References(id: string): Promise<(Paper & { influential?: boolean })[]> {
  const data = (await s2(
    `/graph/v1/paper/${encodeURIComponent(id)}/references?fields=isInfluential,${EDGE_FIELDS}&limit=200`,
  )) as { data?: { isInfluential?: boolean; citedPaper: S2Paper }[] } | null;
  return (data?.data ?? []).flatMap((d) => {
    const p = s2ToPaper(d.citedPaper);
    return p ? [{ ...p, influential: d.isInfluential }] : [];
  });
}

export async function s2Citations(id: string): Promise<(Paper & { influential?: boolean })[]> {
  const data = (await s2(
    `/graph/v1/paper/${encodeURIComponent(id)}/citations?fields=isInfluential,${EDGE_FIELDS}&limit=500`,
  )) as { data?: { isInfluential?: boolean; citingPaper: S2Paper }[] } | null;
  return (data?.data ?? []).flatMap((d) => {
    const p = s2ToPaper(d.citingPaper);
    return p ? [{ ...p, influential: d.isInfluential }] : [];
  });
}

export async function s2Recommend(positive: string[], negative: string[]): Promise<Paper[]> {
  const data = (await s2(`/recommendations/v1/papers?fields=${EDGE_FIELDS}&limit=100`, {
    method: "POST",
    body: JSON.stringify({ positivePaperIds: positive.slice(0, 100), negativePaperIds: negative.slice(0, 100) }),
  })) as { recommendedPapers?: S2Paper[] } | null;
  return (data?.recommendedPapers ?? []).flatMap((p) => {
    const x = s2ToPaper(p);
    return x ? [x] : [];
  });
}
