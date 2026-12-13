"use client";

import { useRef } from "react";
import { useReservedSpace } from "@/components/ui/use-reserved-space";
import { reloadPage } from "@/lib/session/navigate";
import { useWaitingUpdate } from "@/lib/hooks/use-waiting-update";

type Props = {
  /* Whether the signed-in member still has records being sent (#33). */
  hasUnsynced: () => Promise<boolean>;
  reload?: () => void;
};

/*
 * "A new version is ready". It never reloads on its own: the member chooses,
 * and is asked to wait while saved visits are still waiting to sync.
 */
export function UpdatePrompt({ hasUnsynced, reload = reloadPage }: Props) {
  const { waiting, blockedBySync, update } = useWaitingUpdate(hasUnsynced, reload);
  const bannerRef = useRef<HTMLDivElement | null>(null);
  useReservedSpace("--banner-top", bannerRef, waiting !== null);

  if (!waiting) return null;

  return (
    <div
      ref={bannerRef}
      role="status"
      className="fixed top-0 right-0 left-(--rail-offset) z-30 border-b border-border bg-surface px-4 py-3 pt-[max(--spacing(3),env(safe-area-inset-top))]"
    >
      <div className="mx-auto flex max-w-column flex-wrap items-center gap-3">
        <p className="min-w-0 flex-[1_1_12ch] text-body">
          {blockedBySync
            ? "Update ready. Reload once your saved visits have synced."
            : "Update available."}
        </p>
        <button
          type="button"
          onClick={() => {
            void update();
          }}
          className="min-h-11 btn-primary rounded-lg px-4 text-body font-semibold"
        >
          Reload
        </button>
      </div>
    </div>
  );
}
