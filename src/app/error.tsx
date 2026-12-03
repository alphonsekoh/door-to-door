"use client";

import { ErrorState } from "@/components/shell/error-state";

/* Drawn in place of the screen, inside the shell. `retry`, not `reset`: it
   fetches the segment again, which also recovers a server component's failure. */
export default function Error({ retry }: { error: unknown; retry: () => void }) {
  return <ErrorState retry={retry} />;
}
