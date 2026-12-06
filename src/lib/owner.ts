"use client";

import { useEffect, useState } from "react";

let request: Promise<boolean> | null = null;

function fetchOwner() {
  request ??= fetch("/api/me")
    .then((r) => r.json())
    .then((d) => Boolean(d.owner))
    .catch(() => false);
  return request;
}

/** True when the owner is signed in, false for visitors, null while checking. */
export function useOwner() {
  const [owner, setOwner] = useState<boolean | null>(null);
  useEffect(() => {
    fetchOwner().then(setOwner);
  }, []);
  return owner;
}
