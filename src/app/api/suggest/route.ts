import { NextResponse } from "next/server";
import { getCategories, q, saveCategory, setPlacement } from "@/lib/db";
import { fail } from "@/lib/http";
import { applyAdjustment, lastAgentRun, openSuggestions, slugify } from "@/lib/suggest";
import type { Category } from "@/lib/types";

export const runtime = "nodejs";

export async function GET() {
  try {
    const [open, last] = await Promise.all([openSuggestions(), lastAgentRun()]);
    return NextResponse.json({ open, last });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  try {
    const { id, action } = (await req.json()) as { id: number; action: "apply" | "dismiss" };
    const s = (await openSuggestions()).find((x) => x.id === id);
    if (!s) return fail(new Error("Suggestion not found"), 404);
    if (action === "apply") {
      const cats = await getCategories();
      if (s.kind === "new") {
        let cid = slugify(s.payload.name);
        while (cats.some((c) => c.id === cid)) cid += "-2";
        const c: Category = {
          id: cid,
          name: s.payload.name,
          description: s.payload.description,
          keywords: s.payload.keywords,
          arxiv: s.payload.arxiv_query,
          openalex: s.payload.openalex_query,
          openalexTopics: s.payload.topic_id ? [s.payload.topic_id] : [],
          ...(s.payload.groups?.length ? { groups: s.payload.groups } : {}),
          enabled: true,
          position: cats.length,
        };
        await saveCategory(c);
        for (const key of s.payload.example_keys ?? []) await setPlacement(key, cid, "you", "Example for the new category");
      } else {
        const c = cats.find((x) => x.id === s.payload.category_id);
        if (!c) return fail(new Error("That category no longer exists."), 404);
        await saveCategory(applyAdjustment(c, s.payload));
      }
    }
    await q(`UPDATE $S.suggestions SET status = $1 WHERE id = $2`, [action === "apply" ? "applied" : "dismissed", id]);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
