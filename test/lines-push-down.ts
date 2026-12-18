import { vi } from "vitest";

/* How tall a saved line is in the screens' tests. */
export const LINE_HEIGHT = 40;

/*
 * jsdom lays nothing out: here every box stands at 100, and a saved line (a
 * plain `notice-info` paragraph, no role) pushes down everything after it, as
 * it does in the page. Returns the page's `scrollBy`, which a held control
 * is scrolled back by. The page is tall: jsdom's `scrollHeight` is 0, which would put
 * the end of the scroll at the top and clamp every hold to nothing (#338).
 */
export function linesPushDown() {
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(100_000);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    let lines = 0;
    for (const line of document.querySelectorAll("p.notice-info:not([role])")) {
      if (line.compareDocumentPosition(this) & Node.DOCUMENT_POSITION_FOLLOWING) lines += 1;
    }
    return new DOMRect(0, 100 + lines * LINE_HEIGHT, 100, 40);
  });
  return vi.spyOn(window, "scrollBy").mockImplementation((options?: unknown) => {
    if (typeof options === "object" && options !== null && "top" in options) {
      Object.defineProperty(window, "scrollY", {
        configurable: true,
        value: window.scrollY + Number(options.top),
      });
    }
  });
}
