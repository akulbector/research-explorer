import { NextResponse } from "next/server";
import { clearReaction, getCategories, getPlacements, getRated, setPlacement, setReaction, upsertPaper } from "@/lib/db";
import { fail } from "@/lib/http";
import { placePaper } from "@/lib/place";
import { resolveLink, resolvePdf, type PdfInput } from "@/lib/resolve";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function GET() {
  try {
    const [rated, placements] = await Promise.all([getRated(), getPlacements()]);
    return NextResponse.json({ rated, placements: Object.fromEntries(placements) });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { links?: string[]; pdf?: PdfInput };
    const results: { input: string; ok: boolean; title?: string; category?: string | null; why?: string | null; error?: string }[] = [];
    const names = new Map((await getCategories()).map((c) => [c.id, c.name]));
    const place = async (p: Parameters<typeof placePaper>[0]) => {
      const pl = await placePaper(p).catch(() => null);
      return { category: pl?.category ? (names.get(pl.category) ?? pl.category) : null, why: pl?.why ?? null };
    };
    if (body.pdf) {
      const p = await resolvePdf(body.pdf);
      await upsertPaper(p);
      await setReaction(p.key, 1, "pdf");
      results.push({ input: body.pdf.filename ?? "PDF", ok: true, title: p.title, ...(await place(p)) });
    }
    for (const link of (body.links ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 30)) {
      try {
        const p = await resolveLink(link);
        await upsertPaper(p);
        await setReaction(p.key, 1, "link");
        results.push({ input: link, ok: true, title: p.title, ...(await place(p)) });
      } catch (e) {
        results.push({ input: link, ok: false, error: e instanceof Error ? e.message : String(e) });
      }
    }
    return NextResponse.json({ results });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request) {
  const key = new URL(req.url).searchParams.get("key");
  if (!key) return fail(new Error("Missing key"), 400);
  await clearReaction(key);
  return NextResponse.json({ ok: true });
}

// Set a placement by hand: { key, category } with category null for "no category".
export async function PATCH(req: Request) {
  try {
    const { key, category } = (await req.json()) as { key: string; category: string | null };
    if (!key) return fail(new Error("Missing key"), 400);
    await setPlacement(key, category, "you", "Set by you");
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
