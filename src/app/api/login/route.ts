import { NextResponse } from "next/server";
import { COOKIE, passwordRequired, sessionValue } from "@/lib/auth";

export const runtime = "nodejs";

const attempts = new Map<string, { n: number; until: number }>();

export async function POST(req: Request) {
  if (!passwordRequired()) return NextResponse.redirect(new URL("/", req.url), 303);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const now = Date.now();
  const a = attempts.get(ip);
  if (a && a.until > now && a.n >= 20) return NextResponse.json({ error: "Too many attempts. Wait 15 minutes." }, { status: 429 });
  const form = await req.formData().catch(() => null);
  const password = String(form?.get("password") ?? "");
  const next = String(form?.get("next") ?? "/");
  if (password !== process.env.APP_PASSWORD) {
    attempts.set(ip, { n: a && a.until > now ? a.n + 1 : 1, until: now + 15 * 60 * 1000 });
    const url = new URL("/login", req.url);
    url.searchParams.set("error", "1");
    url.searchParams.set("next", next);
    return NextResponse.redirect(url, 303);
  }
  attempts.delete(ip);
  const res = NextResponse.redirect(new URL(next.startsWith("/") && !next.startsWith("//") ? next : "/", req.url), 303);
  res.cookies.set(COOKIE, await sessionValue(), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  return res;
}
