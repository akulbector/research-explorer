import { XMLParser } from "fast-xml-parser";
import { cleanTitle, type Paper } from "../types";

const UA = "research-explorer/0.1 (personal research feed)";
let lastCall = 0;

async function politeFetch(url: string) {
  // arXiv asks clients to wait 3 seconds between requests.
  const wait = lastCall + 3100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall = Date.now();
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`arXiv API returned ${res.status}`);
  return res.text();
}

export function arxivIdFromUrl(s: string): string | undefined {
  const m =
    s.match(/arxiv\.org\/(?:abs|pdf|html)\/([a-z\-]+(?:\.[A-Z]{2})?\/\d{7}|\d{4}\.\d{4,5})/i) ||
    s.match(/^(?:arxiv:)?\s*(\d{4}\.\d{4,5})(?:v\d+)?$/i) ||
    s.match(/\barXiv:\s*(\d{4}\.\d{4,5})/i);
  return m?.[1];
}

type Entry = {
  id: string;
  title: string;
  summary: string;
  published: string;
  author?: { name: string } | { name: string }[];
  category?: { "@_term": string } | { "@_term": string }[];
  "arxiv:doi"?: string;
  "arxiv:journal_ref"?: string;
};

const parser = new XMLParser({ ignoreAttributes: false, textNodeName: "#text" });

function clean(s: string) {
  return String(s ?? "").replace(/\s+/g, " ").trim();
}

function toPaper(e: Entry): Paper & { cats: string[] } {
  const id = String(e.id).replace(/^https?:\/\/arxiv\.org\/abs\//, "").replace(/v\d+$/, "");
  const authors = (Array.isArray(e.author) ? e.author : e.author ? [e.author] : []).map((a) => clean(a.name));
  const cats = (Array.isArray(e.category) ? e.category : e.category ? [e.category] : []).map((c) => c["@_term"]);
  const date = String(e.published).slice(0, 10);
  return {
    key: `arxiv:${id}`,
    title: cleanTitle(clean(e.title)),
    abstract: clean(e.summary),
    authors,
    year: Number(date.slice(0, 4)),
    date,
    url: `https://arxiv.org/abs/${id}`,
    pdfUrl: `https://arxiv.org/pdf/${id}`,
    venue: e["arxiv:journal_ref"] ? clean(String(e["arxiv:journal_ref"])) : `arXiv ${cats[0] ?? ""}`.trim(),
    arxiv: id,
    doi: e["arxiv:doi"] ? String(e["arxiv:doi"]).toLowerCase() : undefined,
    source: "arxiv",
    cats,
  };
}

function parseFeed(xml: string) {
  const doc = parser.parse(xml);
  const entries = doc?.feed?.entry;
  const list: Entry[] = Array.isArray(entries) ? entries : entries ? [entries] : [];
  return list.filter((e) => e.title && e.title !== "Error").map(toPaper);
}

function stamp(d: Date) {
  return d.toISOString().slice(0, 10).replaceAll("-", "") + "0000";
}

export async function arxivRecent(query: string, days: number, max = 1500) {
  const to = new Date(Date.now() + 86400_000);
  const from = new Date(Date.now() - days * 86400_000);
  const search = `(${query}) AND submittedDate:[${stamp(from)} TO ${stamp(to)}]`;
  const url =
    `https://export.arxiv.org/api/query?search_query=${encodeURIComponent(search)}` +
    `&sortBy=submittedDate&sortOrder=descending&max_results=${max}`;
  return parseFeed(await politeFetch(url));
}

export async function arxivById(ids: string[]) {
  if (!ids.length) return [];
  const url = `https://export.arxiv.org/api/query?id_list=${ids.join(",")}&max_results=${ids.length}`;
  return parseFeed(await politeFetch(url));
}

// A small evaluator for the arXiv query syntax used by categories, so papers from one
// combined API call can be assigned to the categories whose queries they match.
type Node =
  | { t: "term"; field: string; value: string }
  | { t: "and" | "or" | "andnot"; a: Node; b: Node };

function tokenize(q: string): string[] {
  const out: string[] = [];
  const re = /\s*(\(|\)|[a-z]+:"[^"]*"|[a-z]+:[^\s()]+|"[^"]*"|[^\s()]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(q))) out.push(m[1]);
  return out;
}

export function parseArxivQuery(q: string): Node | null {
  const toks = tokenize(q);
  let i = 0;
  function primary(): Node | null {
    const t = toks[i++];
    if (t === undefined) return null;
    if (t === "(") {
      const n = expr();
      if (toks[i] === ")") i++;
      return n;
    }
    const m = t.match(/^([a-z]+):(.*)$/i);
    if (m) return { t: "term", field: m[1].toLowerCase(), value: m[2].replace(/^"|"$/g, "").toLowerCase() };
    return { t: "term", field: "all", value: t.replace(/^"|"$/g, "").toLowerCase() };
  }
  function expr(): Node | null {
    let left = primary();
    while (i < toks.length && toks[i] !== ")") {
      const op = toks[i].toUpperCase();
      if (op === "AND" || op === "OR" || op === "ANDNOT") {
        i++;
        const right = primary();
        if (!left || !right) return left ?? right;
        left = { t: op === "AND" ? "and" : op === "OR" ? "or" : "andnot", a: left, b: right };
      } else {
        const right = primary();
        if (!left || !right) return left ?? right;
        left = { t: "and", a: left, b: right };
      }
    }
    return left;
  }
  return expr();
}

function wordMatch(text: string, value: string) {
  const esc = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "[\\s-]+");
  return new RegExp(`\\b${esc}`, "i").test(text);
}

export function matchesArxivQuery(node: Node | null, p: { title: string; abstract?: string; cats: string[] }): boolean {
  if (!node) return false;
  switch (node.t) {
    case "and":
      return matchesArxivQuery(node.a, p) && matchesArxivQuery(node.b, p);
    case "or":
      return matchesArxivQuery(node.a, p) || matchesArxivQuery(node.b, p);
    case "andnot":
      return matchesArxivQuery(node.a, p) && !matchesArxivQuery(node.b, p);
    case "term": {
      const v = node.value;
      if (node.field === "cat") {
        if (v.endsWith("*")) return p.cats.some((c) => c.toLowerCase().startsWith(v.slice(0, -1)));
        return p.cats.some((c) => c.toLowerCase() === v);
      }
      if (node.field === "ti") return wordMatch(p.title, v);
      if (node.field === "abs") return wordMatch(p.abstract ?? "", v);
      return wordMatch(`${p.title} ${p.abstract ?? ""}`, v);
    }
  }
}
