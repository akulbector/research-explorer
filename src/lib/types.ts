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
};

export type Reaction = { key: string; value: number; via: string; createdAt: string };

export type Mode = "new" | "classics" | "timemachine" | "rising" | "rabbithole" | "foryou";

export type FeedResponse = {
  mode: Mode;
  papers: Paper[];
  info?: string;
  warnings: string[];
  year?: number;
  seeds?: { key: string; title: string }[];
};
