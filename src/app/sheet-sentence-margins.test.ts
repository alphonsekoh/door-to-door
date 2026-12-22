import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

/* The declarations of the first rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no rule for ${selector}`);
  return css.slice(start, css.indexOf("}", start));
}

describe("a sentence in a sheet's body (#353)", () => {
  it("keeps only the focus room below it: the sheet covers the nav and the install banner", () => {
    const body = rule(
      "[data-sheet-body] :is(.scroll-clear-sentence, .scroll-clear-sentence-bottom)",
    );
    expect(body).toContain("scroll-margin-bottom: var(--focus-room)");
    expect(body).not.toContain("--nav-height");
    expect(body).not.toContain("--banner-bottom");
  });

  it("keeps nothing above it: no banner or sync row sits over a sheet's body", () => {
    expect(rule("[data-sheet-body] .scroll-clear-sentence")).toContain("scroll-margin-top: 0");
  });
});
