import { NextResponse } from "next/server";
import { fail } from "@/lib/http";
import { feed } from "@/lib/modes";
import type { Mode } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

const MODES: Mode[] = ["new", "classics", "timemachine", "rising", "rabbithole", "foryou"];

export async function GET(req: Request) {
  const u = new URL(req.url);
  const mode = (u.searchParams.get("mode") ?? "new") as Mode;
  if (!MODES.includes(mode)) return fail(new Error("Unknown mode"), 400);
  try {
    const year = Number(u.searchParams.get("year")) || undefined;
    return NextResponse.json(
      await feed(mode, {
        cat: u.searchParams.get("cat") ?? undefined,
        seed: u.searchParams.get("seed") ?? undefined,
        year,
        sort: u.searchParams.get("sort") ?? undefined,
        seedKey: u.searchParams.get("seedKey") ?? undefined,
      }),
    );
  } catch (e) {
    return fail(e);
  }
}
