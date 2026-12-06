import { NextResponse } from "next/server";
import { agentAuthorized, fail } from "@/lib/http";
import { storeSuggestions, SuggestionsInput } from "@/lib/suggest";

export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!agentAuthorized(req)) return fail(new Error("Bad or missing token"), 401);
  try {
    const parsed = SuggestionsInput.safeParse(await req.json());
    if (!parsed.success) return fail(new Error(`Invalid suggestions: ${parsed.error.message}`), 400);
    const stored = await storeSuggestions(parsed.data);
    return NextResponse.json({ ok: true, ...stored });
  } catch (e) {
    return fail(e);
  }
}
