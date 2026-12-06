export const COOKIE = "re_session";

async function sha256(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function passwordRequired() {
  return Boolean(process.env.APP_PASSWORD);
}

export async function sessionValue() {
  return sha256(`${process.env.APP_PASSWORD}:${process.env.SESSION_SECRET ?? "research-explorer"}:v1`);
}

export async function sessionOk(cookie: string | undefined) {
  if (!passwordRequired()) return true;
  if (!cookie) return false;
  return cookie === (await sessionValue());
}

export async function isOwner(req: Request) {
  const cookie = req.headers
    .get("cookie")
    ?.split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);
  return sessionOk(cookie);
}
