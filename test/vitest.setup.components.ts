import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach } from "vitest";
import { ignoreFocusWhileInert } from "./inert-focus";
import { knownSessionKind } from "@/lib/session/known-kind";

/* Sheets still leave through AnimatePresence, a frame later, but no test
   waits out a spring. Tests about the motion itself set what they need. */
MotionGlobalConfig.skipAnimations = true;

/* jsdom lays nothing out, so it has no scrollIntoView; sheets call it when a
   field takes focus. Tests that care spy on it. */
Element.prototype.scrollIntoView = function scrollIntoView() {
  return undefined;
};

/* Nor does it implement window.scrollTo; it only prints "Not implemented". */
window.scrollTo = function scrollTo() {
  return undefined;
};

/* A browser ignores focus() inside an [inert] subtree; jsdom does not (#318). */
let inertFocus: ReturnType<typeof ignoreFocusWhileInert> | undefined;
beforeEach(() => {
  inertFocus = ignoreFocusWhileInert();
});

afterEach(() => {
  inertFocus?.mockRestore();
  cleanup();
  /* What a screen heard of the session lives as long as the page, and each
     test is a fresh page. */
  knownSessionKind.forget();
});
