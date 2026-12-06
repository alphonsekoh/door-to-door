import { vi } from "vitest";

/* How tall a saved line is in the screens' tests. */
export const LINE_HEIGHT = 40;

/*
 * jsdom lays nothing out: here every box stands at 100, and a saved line (a
 * plain `notice-info` paragraph, no role) pushes down everything after it, as
 * it does in the page. Returns the page's `scrollBy`, which a held control
 * is scrolled back by.
 */
export function linesPushDown() {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    let lines = 0;
    for (const line of document.querySelectorAll("p.notice-info:not([role])")) {
      if (line.compareDocumentPosition(this) & Node.DOCUMENT_POSITION_FOLLOWING) lines += 1;
    }
    return new DOMRect(0, 100 + lines * LINE_HEIGHT, 100, 40);
  });
  return vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
}
