"use client";

import "./globals.css";
import { useEffect, useRef } from "react";
import { goTo } from "@/lib/session/navigate";

/*
 * Only a throw in the shell itself gets here: it replaces the root layout, so
 * there is no nav, no session and no Update. Back is a full load to the
 * start, as the shell's state is what broke.
 */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);

  return (
    <html lang="en">
      <body className="font-sans antialiased">
        <title>Something went wrong · Door to Door</title>
        <main className="mx-auto w-full max-w-column space-y-4 px-4 py-6">
          <h1 ref={heading} tabIndex={-1} className="text-heading font-semibold focus:outline-none">
            Something went wrong
          </h1>
          <p className="text-body">The app could not be shown. Anything you saved is safe.</p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={retry}
              className="min-h-11 btn-primary rounded-lg px-4 text-body font-semibold"
            >
              Try again
            </button>
            <button
              type="button"
              onClick={() => {
                goTo("/");
              }}
              className="min-h-11 btn-secondary rounded-lg px-4 text-body font-medium"
            >
              Back to session
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
