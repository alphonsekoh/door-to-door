"use client";

import { useSyncExternalStore } from "react";

/* Tailwind's `lg` (--breakpoint-lg in globals.css, which a test ties this to).
   The min-width form, as the compiled CSS has it: Safari 15.4 to 16.3 reads
   :has() but not range queries, and the two must agree. */
export const WIDE_QUERY = "(min-width: 64rem)";

function subscribe(onChange: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => undefined;
  const list = window.matchMedia(WIDE_QUERY);
  list.addEventListener("change", onChange);
  return () => {
    list.removeEventListener("change", onChange);
  };
}

/*
 * Only for what CSS cannot say: how a sheet moves, and whether it drags. The
 * layout itself is never chosen here, so folding a phone open mounts and
 * unmounts nothing (D-283-2). The server render assumes the phone.
 */
export function useWideScreen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => typeof window.matchMedia === "function" && window.matchMedia(WIDE_QUERY).matches,
    () => false,
  );
}
