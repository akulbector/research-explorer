import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, passwordRequired, sessionOk } from "@/lib/auth";

// Anyone can open these. The agent routes check their own bearer token.
const OPEN = ["/login", "/api/login", "/api/logout", "/api/agent", "/api/me"];
// Visitors may read these with GET. Every other API call needs the owner's session.
// /api/feed serves visitors only saved lists, so they never trigger source requests.
const PUBLIC_READ = ["/api/feed", "/api/library", "/api/categories", "/api/suggest"];

export async function proxy(req: NextRequest) {
  if (!passwordRequired()) return NextResponse.next();
  const { pathname } = req.nextUrl;
  if (OPEN.some((p) => pathname === p || pathname.startsWith(p + "/"))) return NextResponse.next();
  if (await sessionOk(req.cookies.get(COOKIE)?.value)) return NextResponse.next();
  if (!pathname.startsWith("/api/")) return NextResponse.next();
  if (req.method === "GET" && PUBLIC_READ.includes(pathname)) return NextResponse.next();
  return NextResponse.json({ error: "Only the owner can do this. Sign in first." }, { status: 401 });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
