import { NextResponse } from "next/server";
import { clearReaction, setReaction, upsertPaper } from "@/lib/db";
import { fail } from "@/lib/http";
import type { Paper } from "@/lib/types";

export const runtime = "nodejs";

// value: 1 = like, -1 = not interested, 0 = already read / hide, null = undo.
export async function POST(req: Request) {
  try {
    const { paper, value } = (await req.json()) as { paper: Paper; value: number | null };
    if (!paper?.key || !paper.title) return fail(new Error("Missing paper"), 400);
    if (value === null) {
      await clearReaction(paper.key);
    } else {
      if (![1, -1, 0].includes(value)) return fail(new Error("Bad value"), 400);
      await upsertPaper(paper);
      await setReaction(paper.key, value);
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
