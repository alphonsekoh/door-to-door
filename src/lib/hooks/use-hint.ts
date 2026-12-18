"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { HINTS_CHANGED, dismissHint, isHintDismissed } from "@/lib/follow-ups/hints";

function subscribe(onChange: () => void): () => void {
  window.addEventListener(HINTS_CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(HINTS_CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/*
 * A dismissible first-use hint. The server and the first client render say
 * dismissed, so nothing is drawn until the phone's own answer is read after
 * hydration: no mismatch, and no hint flashing up for someone who closed it.
 */
export function useHint(id: string): { show: boolean; dismiss: () => void } {
  const dismissed = useSyncExternalStore(
    subscribe,
    () => isHintDismissed(id),
    () => true,
  );
  // React re-checks the store once its passive effects run, which under load
  // can be after a tap; hiding here makes the tap's own render hide the hint.
  // It also hides it when the storage write fails, until the next mount.
  const [hidHere, setHidHere] = useState(false);
  const dismiss = useCallback(() => {
    dismissHint(id);
    setHidHere(true);
  }, [id]);
  return { show: !dismissed && !hidHere, dismiss };
}
