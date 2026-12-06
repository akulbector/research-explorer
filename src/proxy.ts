import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, passwordRequired, sessionOk } from "@/lib/auth";

const OPEN = ["/login", "/api/login", "/api/agent"];

export async function proxy(req: NextRequest) {
  if (!passwordRequired()) return NextResponse.next();
  const { pathname } = req.nextUrl;
  if (OPEN.some((p) => pathname === p || pathname.startsWith(p + "/"))) return NextResponse.next();
  if (await sessionOk(req.cookies.get(COOKIE)?.value)) return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  url.searchParams.set("next", pathname);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
