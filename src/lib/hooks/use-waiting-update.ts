"use client";

import { useEffect, useState } from "react";
import { reloadPage } from "@/lib/session/navigate";
import { activateWaitingWorker, watchForWaitingWorker } from "@/lib/pwa/sw-update";

/*
 * A newer worker waiting behind the one in charge, and the member's choice to
 * switch to it. One hook for the banner and the error state, so the two share
 * one check and cannot disagree. It never reloads on its own (D-32-6): the
 * member is asked to wait while their saved visits are still being sent.
 */
export function useWaitingUpdate(hasUnsynced: () => Promise<boolean>, reload = reloadPage) {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const [blockedBySync, setBlockedBySync] = useState(false);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let stop: (() => void) | undefined;
    let cancelled = false;

    // `ready` rather than getRegistration(): on the very first load that
    // can resolve before the worker has been registered at all.
    void navigator.serviceWorker.ready.then((registration) => {
      if (cancelled) return;
      stop = watchForWaitingWorker(
        registration,
        () => navigator.serviceWorker.controller !== null,
        setWaiting,
      );
    });

    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  async function update() {
    if (waiting === null) return;
    if (await hasUnsynced()) {
      setBlockedBySync(true);
      return;
    }
    setBlockedBySync(false);
    activateWaitingWorker(waiting, reload);
  }

  return { waiting, blockedBySync, update };
}
