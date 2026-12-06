import { NextResponse } from "next/server";
import { DAILY_MODES, refreshDaily, type DailyMode } from "@/lib/daily";
import { agentAuthorized, fail } from "@/lib/http";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: Request) {
  if (!agentAuthorized(req)) return fail(new Error("Bad or missing token"), 401);
  const mode = new URL(req.url).searchParams.get("mode") as DailyMode | null;
  if (!mode || !DAILY_MODES.includes(mode)) return fail(new Error(`mode must be one of ${DAILY_MODES.join(", ")}`), 400);
  try {
    return NextResponse.json(await refreshDaily(mode));
  } catch (e) {
    return fail(e);
  }
}
