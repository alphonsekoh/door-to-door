"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { useRole } from "@/lib/hooks/use-role";
import { useWaitingUpdate } from "@/lib/hooks/use-waiting-update";
import { hasRecordsToSend } from "@/lib/pwa/sw-update";
import { canRetrace } from "@/lib/session/screen-trail";

const noSubscription = () => () => undefined;

/*
 * What a screen that threw is replaced with, drawn inside the shell so the
 * nav and the sync bar stay. It says nothing about the error: a stale app's
 * crash tells the member nothing they can act on (D-165-2). Try again cannot
 * fix old code, so a waiting update is offered first, through the banner's
 * own hook and its wait for unsent records (D-32-6, D-33-14).
 */
export function ErrorState({ retry }: { retry: () => void }) {
  const { isSignedIn, userId } = useRole();
  const pathname = usePathname();
  const { waiting, blockedBySync, update } = useWaitingUpdate(() => hasRecordsToSend(userId));
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);

  /* The trail is not an event source: the store's post-commit re-check reads it
     again after ScreenTrailKeeper's effect (an earlier sibling) has recorded
     this path, which a read during render would miss. */
  const retraceable = useSyncExternalStore(noSubscription, canRetrace, () => false);

  const offerUpdate = isSignedIn && waiting !== null;
  const somewhereToGo = retraceable || pathname !== "/";

  return (
    <>
      <PageHeader
        title="Something went wrong"
        titleRef={heading}
        back={somewhereToGo ? { href: "/", label: "Back", retrace: true } : undefined}
      />
      <div className="space-y-4">
        <p className="text-body">This screen could not be shown. Anything you saved is safe.</p>
        {offerUpdate ? (
          <p className="text-body">
            {blockedBySync
              ? "Update ready. Reload once your saved visits have synced."
              : "A newer version of the app is ready, and may fix this."}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-3">
          {offerUpdate ? (
            <button
              type="button"
              onClick={() => {
                void update();
              }}
              className="min-h-11 btn-primary rounded-lg px-4 text-body font-semibold"
            >
              Reload
            </button>
          ) : null}
          <button
            type="button"
            onClick={retry}
            className={`min-h-11 rounded-lg px-4 text-body font-semibold ${
              offerUpdate ? "btn-secondary" : "btn-primary"
            }`}
          >
            Try again
          </button>
        </div>
      </div>
    </>
  );
}
