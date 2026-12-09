export type Topic = { id: string; name: string; subfield?: string; field?: string };

export type Paper = {
  key: string;
  title: string;
  abstract?: string;
  authors?: string[];
  year?: number;
  date?: string;
  url?: string;
  pdfUrl?: string;
  venue?: string;
  arxiv?: string;
  doi?: string;
  s2?: string;
  openalex?: string;
  citations?: number;
  citationsPerYear?: number;
  fwci?: number;
  topics?: Topic[];
  source: "arxiv" | "openalex" | "s2" | "web" | "pdf";
  // Filled in by ranking.
  hf?: number;
  bsky?: number;
  score?: number;
  category?: string;
  similarTo?: string;
  note?: string;
  seeds?: string[];
};

export type Category = {
  id: string;
  name: string;
  description: string;
  keywords: string[];
  arxiv: string | null;
  openalex: string | null;
  openalexTopics: string[];
  enabled: boolean;
  position: number;
  /** Group ids from GROUPS in lib/groups.ts. Missing means the default for this category id. */
  groups?: string[];
};

export type Reaction = { key: string; value: number; via: string; createdAt: string };

export type Mode = "new" | "classics" | "timemachine" | "rising" | "rabbithole" | "foryou";

export type FeedResponse = {
  mode: Mode;
  papers: Paper[];
  info?: string;
  warnings: string[];
  year?: number;
  /** Time machine only: 1-12 when the list covers one month of `year`. */
  month?: number;
  seeds?: { key: string; title: string }[];
  /** When the owner last loaded this list. Set on lists served from the saved copy. */
  loadedAt?: string;
};

const ACCENTS: Record<string, Record<string, string>> = {
  "'": { a: "á", e: "é", i: "í", o: "ó", u: "ú", y: "ý", c: "ć", n: "ń", s: "ś", z: "ź", A: "Á", E: "É", I: "Í", O: "Ó", U: "Ú" },
  "`": { a: "à", e: "è", i: "ì", o: "ò", u: "ù", A: "À", E: "È" },
  '"': { a: "ä", e: "ë", i: "ï", o: "ö", u: "ü", y: "ÿ", A: "Ä", O: "Ö", U: "Ü" },
  "^": { a: "â", e: "ê", i: "î", o: "ô", u: "û" },
  "~": { a: "ã", n: "ñ", o: "õ", N: "Ñ" },
  c: { c: "ç", C: "Ç" },
  v: { c: "č", s: "š", z: "ž", r: "ř", e: "ě", C: "Č", S: "Š", Z: "Ž" },
};

// Turn LaTeX accents and markup in titles (common in arXiv metadata) into plain text.
export function cleanTitle(t: string): string {
  return t
    .replace(/\\(['`"^~])\s*\{?\\?([a-zA-Z])\}?/g, (_m, acc: string, ch: string) => ACCENTS[acc]?.[ch] ?? ch)
    .replace(/\\([cv])\{([a-zA-Z])\}/g, (_m, acc: string, ch: string) => ACCENTS[acc]?.[ch] ?? ch)
    .replace(/\{\\(['`"^~])([a-zA-Z])\}/g, (_m, acc: string, ch: string) => ACCENTS[acc]?.[ch] ?? ch)
    .replace(/\\(textit|textbf|emph|mathrm|mathbf|mathcal|texttt)\{([^}]*)\}/g, "$2")
    .replace(/\$([^$]*)\$/g, "$1")
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
