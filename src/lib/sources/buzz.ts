import { cached } from "../db";

export type Buzz = Record<string, { hf?: number; bsky?: number }>;

async function hfDay(date: string): Promise<Record<string, number>> {
  return cached(`hf:${date}`, 12 * 3600, async () => {
    const res = await fetch(`https://huggingface.co/api/daily_papers?date=${date}&limit=100`, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return {};
    const list = (await res.json()) as { paper: { id: string; upvotes?: number } }[];
    return Object.fromEntries(list.map((x) => [x.paper.id, x.paper.upvotes ?? 0]));
  });
}

async function bluesky(days: number): Promise<Record<string, number>> {
  return cached(`bsky:${days}:${new Date().toISOString().slice(0, 10)}`, 6 * 3600, async () => {
    const since = new Date(Date.now() - days * 86400_000).toISOString();
    const counts: Record<string, number> = {};
    let cursor: string | undefined;
    for (let page = 0; page < 4; page++) {
      const url = new URL("https://api.bsky.app/xrpc/app.bsky.feed.searchPosts");
      url.searchParams.set("q", "arxiv");
      url.searchParams.set("domain", "arxiv.org");
      url.searchParams.set("sort", "top");
      url.searchParams.set("since", since);
      url.searchParams.set("limit", "100");
      if (cursor) url.searchParams.set("cursor", cursor);
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) break;
      const data = (await res.json()) as { posts: { likeCount?: number; repostCount?: number; record?: unknown; embed?: unknown }[]; cursor?: string };
      for (const post of data.posts) {
        const text = JSON.stringify([post.record, post.embed]);
        const ids = new Set([...text.matchAll(/arxiv\.org\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5})/g)].map((m) => m[1]));
        for (const id of ids) counts[id] = (counts[id] ?? 0) + (post.likeCount ?? 0) + 2 * (post.repostCount ?? 0) + 1;
      }
      cursor = data.cursor;
      if (!cursor) break;
    }
    return counts;
  });
}

// Engagement for recent arXiv papers: Hugging Face daily-paper upvotes and Bluesky likes/reposts.
export async function recentBuzz(days = 7): Promise<{ buzz: Buzz; warnings: string[] }> {
  const warnings: string[] = [];
  const buzz: Buzz = {};
  const dates = Array.from({ length: days }, (_, i) => new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10));
  const [hf, bs] = await Promise.all([
    Promise.all(dates.map((d) => hfDay(d).catch(() => ({}) as Record<string, number>))),
    bluesky(days).catch(() => {
      warnings.push("Bluesky search failed, so Bluesky counts are missing.");
      return {} as Record<string, number>;
    }),
  ]);
  for (const day of hf) for (const [id, n] of Object.entries(day)) (buzz[id] ??= {}).hf = Math.max(buzz[id].hf ?? 0, n);
  for (const [id, n] of Object.entries(bs)) (buzz[id] ??= {}).bsky = n;
  return { buzz, warnings };
}
