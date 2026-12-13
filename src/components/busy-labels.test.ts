import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * A busy button that swaps its words for narrower ones reflows its row before
 * the row leaves, sliding another control under the thumb (#341). BusyLabel
 * holds the larger of the two, but jsdom lays nothing out, so the source is
 * checked for the next bare "Saving…" ternary pasted in.
 */

const ROOT = process.cwd();
const BUSY = /\?\s*\(?\s*(["`])([^"`\n]*…)\1\s*\)?\s*:/g;

function matches(text: string): string[] {
  return [...text.matchAll(BUSY)].flatMap((found) => (found[2] === undefined ? [] : [found[2]]));
}

function sources(): { file: string; text: string }[] {
  return ["src/components", "src/app"].flatMap((dir) =>
    readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
      .map((file) => ({
        file: `${dir}/${file}`,
        text: readFileSync(join(ROOT, dir, file), "utf8"),
      })),
  );
}

describe("busy button labels", () => {
  it("matches a one-line ternary and the parenthesised multi-line form", () => {
    expect(matches('{busy ? "Saving…" : "Mark done"}')).toEqual(["Saving…"]);
    expect(matches('{busy ? (\n  "Saving…"\n) : "Mark done"}')).toEqual(["Saving…"]);
    expect(matches("{busy ? `Saving…` : 'Mark done'}")).toEqual(["Saving…"]);
  });

  it("does not match the BusyLabel prop", () => {
    expect(matches('<BusyLabel busy={busy} label="Mark done" busyLabel="Saving…" />')).toEqual([]);
  });

  it("finds no bare busy ternary but the two that are not a pressed button", () => {
    const found = sources().flatMap(({ file, text }) =>
      matches(text).map((words) => [file, words]),
    );
    expect(found.sort()).toEqual([
      ["src/components/sessions/create-session-form.tsx", "Loading the follow-up list…"],
      ["src/components/ui/unit-list.tsx", "Sending…"],
    ]);
  });

  it("keeps the held copy of hold-text unseen and unread", () => {
    const css = readFileSync(join(ROOT, "src/app/globals.css"), "utf8");
    const block = /@utility hold-text \{[\s\S]*?\n\}/.exec(css)?.[0] ?? "";
    expect(block).toContain("content: attr(data-hold)");
    expect(block).toContain("visibility: hidden");
  });
});
