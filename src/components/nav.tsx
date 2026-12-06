"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useOwner } from "@/lib/owner";

export function Nav() {
  const path = usePathname();
  const owner = useOwner();
  if (path === "/login") return null;
  const link = (href: string, label: string) => (
    <Link href={href} className={path === href ? "active" : ""}>
      {label}
    </Link>
  );
  return (
    <header className="top">
      <Link href="/" className="brand">
        Research Explorer
      </Link>
      <nav className="nav">
        {link("/", "Feed")}
        {link("/library", "Library")}
        {link("/categories", "Categories")}
      </nav>
      {owner === true ? (
        <form method="post" action="/api/logout">
          <button className="linkbtn small" type="submit">
            Sign out
          </button>
        </form>
      ) : owner === false ? (
        <span className="small muted">
          Read-only. <Link href={`/login?next=${encodeURIComponent(path)}`}>Sign in</Link>
        </span>
      ) : null}
    </header>
  );
}
