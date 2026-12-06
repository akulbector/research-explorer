import { NextResponse } from "next/server";
import { agentAuthorized, fail } from "@/lib/http";
import { agentContext } from "@/lib/suggest";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function GET(req: Request) {
  if (!agentAuthorized(req)) return fail(new Error("Bad or missing token"), 401);
  try {
    const ctx = await agentContext();
    const origin = new URL(req.url).origin;
    return NextResponse.json({ ...ctx, post_suggestions_to: `${origin}/api/agent/suggestions` });
  } catch (e) {
    return fail(e);
  }
}
