import { NextResponse } from "next/server";
import { REFRESH_MODES, isDailyMode, refreshDaily, refreshSnapshot, type RefreshMode } from "@/lib/daily";
import { agentAuthorized, fail } from "@/lib/http";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: Request) {
  if (!agentAuthorized(req)) return fail(new Error("Bad or missing token"), 401);
  const mode = new URL(req.url).searchParams.get("mode") as RefreshMode | null;
  if (!mode || !REFRESH_MODES.includes(mode)) return fail(new Error(`mode must be one of ${REFRESH_MODES.join(", ")}`), 400);
  try {
    return NextResponse.json(isDailyMode(mode) ? await refreshDaily(mode) : await refreshSnapshot(mode));
  } catch (e) {
    return fail(e);
  }
}
