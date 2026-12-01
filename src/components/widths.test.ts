import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * Widths come from the tokens in globals.css (max-w-column, max-w-sheet and
 * the rest), in reader-rems, so a column keeps its measure as the text grows
 * (D-283-3). Tailwind's own screen-sm is 640px of nothing in particular.
 */
describe("widths", () => {
  it("keeps max-w-screen-* out of the app", () => {
    const offenders: string[] = [];
    for (const dir of ["src/components", "src/app"]) {
      const root = join(process.cwd(), dir);
      for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
        if (!/\.tsx?$/.test(file) || /\.test\.tsx?$/.test(file)) continue;
        if (/screen-(sm|md|lg|xl)/.test(readFileSync(join(root, file), "utf8"))) {
          offenders.push(`${dir}/${file}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("defines the tokens the layout reads", () => {
    const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
    for (const token of ["column", "page", "sheet", "dialog", "panel"]) {
      expect(css).toContain(`--container-${token}:`);
    }
  });
});
