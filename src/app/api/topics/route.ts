import { NextResponse } from "next/server";
import { getCategories, saveCategory } from "@/lib/db";
import { fail } from "@/lib/http";
import { slugify, topicSuggestions } from "@/lib/suggest";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function GET() {
  try {
    return NextResponse.json({ topics: await topicSuggestions() });
  } catch (e) {
    return fail(e);
  }
}

// Add an OpenAlex topic as a new category.
export async function POST(req: Request) {
  try {
    const { topicId, name, subfield } = (await req.json()) as { topicId: string; name: string; subfield?: string };
    if (!/^T\d+$/.test(topicId)) return fail(new Error("Bad topic id"), 400);
    const cats = await getCategories();
    let id = slugify(name);
    while (cats.some((c) => c.id === id)) id += "-2";
    await saveCategory({
      id,
      name,
      description: `OpenAlex topic: ${name}${subfield ? ` (${subfield})` : ""}.`,
      keywords: name.toLowerCase().split(/\s+and\s+|,\s*/).filter((k) => k.length > 2),
      arxiv: null,
      openalex: null,
      openalexTopics: [topicId],
      enabled: true,
      position: cats.length,
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
