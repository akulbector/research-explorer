import { arxivById, arxivIdFromUrl } from "./sources/arxiv";
import { workById } from "./sources/openalex";
import { s2Match, s2Paper } from "./sources/s2";
import type { Paper } from "./types";

export type PdfInput = { title?: string; metaTitle?: string; arxiv?: string; doi?: string; text?: string; filename?: string };

function doiFrom(s: string): string | undefined {
  const m = s.match(/\b(10\.\d{4,9}\/[^\s"'<>?#]+)/i);
  if (!m) return undefined;
  return decodeURIComponent(m[1])
    .replace(/(\.full|\.abstract|\.pdf|\/full|\/abstract|\/pdf)+$/i, "")
    .replace(/v\d+$/, (v) => (/^10\.1101\//.test(m[1]) ? "" : v))
    .replace(/[.,;)\]]+$/, "")
    .toLowerCase();
}

function blockedHost(host: string) {
  return /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[?::1\]?$)/i.test(host) || host.endsWith(".internal");
}

type PageMeta = { title?: string; description?: string; doi?: string; arxiv?: string };

async function pageMeta(url: string): Promise<PageMeta> {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol) || blockedHost(u.hostname)) return {};
  const res = await fetch(u, {
    headers: { "User-Agent": "Mozilla/5.0 (research-explorer link resolver)", Accept: "text/html,application/xhtml+xml" },
    redirect: "follow",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok || !(res.headers.get("content-type") ?? "").includes("html")) return {};
  const html = (await res.text()).slice(0, 400_000);
  const meta = (name: string) => {
    const re = new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*>`, "i");
    const tag = html.match(re)?.[0];
    return tag?.match(/content=["']([^"']*)["']/i)?.[1]?.trim();
  };
  const decode = (s?: string) =>
    s?.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  return {
    title: decode(meta("citation_title") || meta("dc.title") || meta("og:title") || html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim()),
    description: decode(meta("citation_abstract") || meta("description") || meta("og:description")),
    doi: meta("citation_doi") ? doiFrom(meta("citation_doi")!) : undefined,
    arxiv: meta("citation_arxiv_id") || undefined,
  };
}

// Fill in OpenAlex topics; single-record lookups are free.
async function withTopics(p: Paper): Promise<Paper> {
  const id = p.openalex ?? (p.arxiv ? `doi:10.48550/arxiv.${p.arxiv}` : p.doi ? `doi:${p.doi}` : null);
  if (!id || p.topics?.length) return p;
  const w = await workById(id).catch(() => null);
  if (!w) return p;
  return { ...p, topics: w.topics, openalex: w.openalex, citations: p.citations ?? w.citations, abstract: p.abstract ?? w.abstract };
}

async function byArxiv(id: string): Promise<Paper | null> {
  const s2 = await s2Paper(`arXiv:${id}`).catch(() => null);
  if (s2) return s2;
  const [a] = await arxivById([id]).catch(() => []);
  if (!a) return null;
  const { cats: _c, ...rest } = a as Paper & { cats?: string[] };
  void _c;
  return rest;
}

async function byDoi(doi: string): Promise<Paper | null> {
  return (await s2Paper(`DOI:${doi}`).catch(() => null)) ?? (await workById(`doi:${doi}`).catch(() => null));
}

export async function resolveLink(input: string): Promise<Paper> {
  const s = input.trim();
  let p: Paper | null = null;
  const arxiv = arxivIdFromUrl(s);
  if (arxiv) p = await byArxiv(arxiv);
  const s2 = s.match(/semanticscholar\.org\/paper\/(?:[^/]+\/)?([0-9a-f]{40})/i)?.[1];
  if (!p && s2) p = await s2Paper(s2).catch(() => null);
  const oa = s.match(/openalex\.org\/(?:works\/)?(W\d+)/i)?.[1];
  if (!p && oa) p = await workById(oa);
  const pmid = s.match(/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)/)?.[1];
  if (!p && pmid) p = await s2Paper(`PMID:${pmid}`).catch(() => null);
  const doi = doiFrom(s);
  if (!p && doi) p = await byDoi(doi);

  if (!p && /^https?:\/\//i.test(s)) {
    const m = await pageMeta(s).catch(() => ({}) as PageMeta);
    if (m.arxiv) p = await byArxiv(m.arxiv);
    if (!p && m.doi) p = await byDoi(m.doi);
    if (!p && m.title && m.title.length > 15) {
      const hit = await s2Match(m.title).catch(() => null);
      if (hit && similar(hit.title, m.title)) p = hit;
    }
    if (!p && (!m.title || doi)) throw new Error(`Could not find a paper or page title for "${s.slice(0, 80)}"`);
    if (!p) {
      // Not a paper we can find in an index (a blog post, a talk, a repo): keep it as a web item.
      const host = new URL(s).hostname.replace(/^www\./, "");
      p = { key: `url:${s.replace(/[#?].*$/, "")}`, title: m.title || s, abstract: m.description, url: s, venue: host, source: "web" };
    }
  }
  if (!p && !/^https?:\/\//i.test(s) && s.length > 10) {
    const hit = await s2Match(s).catch(() => null);
    if (hit) p = hit;
  }
  if (!p) throw new Error(`Could not find a paper for "${s.slice(0, 80)}"`);
  return withTopics(p);
}

function norm(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function similar(a: string, b: string) {
  const A = new Set(norm(a).split(" "));
  const B = norm(b).split(" ");
  const hit = B.filter((w) => A.has(w)).length;
  return hit / Math.max(B.length, 1) > 0.7;
}

export async function resolvePdf(input: PdfInput): Promise<Paper> {
  let p: Paper | null = null;
  if (input.arxiv) p = await byArxiv(input.arxiv);
  if (!p && input.doi) p = await byDoi(input.doi.toLowerCase());
  for (const t of [input.title, input.metaTitle]) {
    if (p || !t || t.length < 12) continue;
    const hit = await s2Match(t).catch(() => null);
    if (hit && similar(hit.title, t)) p = hit;
  }
  if (!p) {
    const title = input.title || input.metaTitle || input.filename || "Untitled PDF";
    p = {
      key: `pdf:${norm(title).slice(0, 120)}`,
      title,
      abstract: input.text?.slice(0, 3000),
      source: "pdf",
      venue: "Uploaded PDF",
    };
    return p;
  }
  return withTopics(p);
}
