import { GROUPS, OTHER } from "@/lib/groups";
import { NextResponse } from "next/server";
import { deleteCategory, getCategories, saveCategory } from "@/lib/db";
import { fail } from "@/lib/http";
import { parseArxivQuery } from "@/lib/sources/arxiv";
import { slugify } from "@/lib/suggest";
import type { Category } from "@/lib/types";

export const runtime = "nodejs";

export async function GET() {
  try {
    return NextResponse.json({ categories: await getCategories(), groups: [...GROUPS, OTHER] });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  try {
    const { category } = (await req.json()) as { category: Partial<Category> };
    if (!category?.name?.trim()) return fail(new Error("A category needs a name."), 400);
    const all = await getCategories();
    let id = category.id || slugify(category.name);
    const existing = all.find((c) => c.id === category.id);
    if (!existing) while (all.some((c) => c.id === id)) id += "-2";
    const arxiv = category.arxiv?.trim() || null;
    if (arxiv && !parseArxivQuery(arxiv)) return fail(new Error("The arXiv query could not be parsed."), 400);
    const c: Category = {
      id,
      name: category.name.trim(),
      description: category.description?.trim() ?? "",
      keywords: (category.keywords ?? []).map((k) => k.trim()).filter(Boolean),
      arxiv,
      openalex: category.openalex?.trim() || null,
      openalexTopics: category.openalexTopics ?? existing?.openalexTopics ?? [],
      enabled: category.enabled ?? true,
      position: category.position ?? existing?.position ?? all.length,
      groups: category.groups ?? existing?.groups,
    };
    if (!c.arxiv && !c.openalex && !c.openalexTopics.length)
      return fail(new Error("Give the category an arXiv query, an OpenAlex query, or both."), 400);
    await saveCategory(c);
    return NextResponse.json({ category: c });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return fail(new Error("Missing id"), 400);
  await deleteCategory(id);
  return NextResponse.json({ ok: true });
}
