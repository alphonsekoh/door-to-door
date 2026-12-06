// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HoldStill } from "@/components/ui/hold-still";
import { holdAnchoring } from "@/lib/anchoring";

/* The height a slot's line says it has; a slot with none is as tall as nothing. */
function lineOf(height: number | null) {
  return height === null ? null : <p data-h={height}>line</p>;
}

type Slot = { watch: string; height: number | null; still?: boolean };

function Page({ slots, inBody = false }: { slots: Slot[]; inBody?: boolean }) {
  const content = (
    <>
      {slots.map((slot, index) => (
        <HoldStill
          key={index}
          watch={slot.watch}
          still={slot.still ?? true}
          open={slot.height !== null}
        >
          {lineOf(slot.height)}
        </HoldStill>
      ))}
      <p data-h="20">after</p>
    </>
  );
  return inBody ? <div data-sheet-body="">{content}</div> : <div>{content}</div>;
}

/*
 * jsdom lays nothing out, so a box's top is the stub's `top` plus what stands
 * above it among its siblings, each as tall as its line says (read from the DOM,
 * so a measure before a commit sees the old one and one after sees the new).
 */
function layout({ top, banner = "56px" }: { top: number; banner?: string }) {
  const seen: string[] = [];
  const heightOf = (element: Element): number => {
    if (element instanceof HTMLElement && element.hidden) return 0;
    return Number((element.firstElementChild ?? element).getAttribute("data-h") ?? 0);
  };
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    seen.push(document.documentElement.style.getPropertyValue("overflow-anchor"));
    if (this.hasAttribute("data-sheet-body"))
      return { top: 0, bottom: 600, height: 600 } as DOMRect;
    let above = 0;
    for (
      let sibling = this.previousElementSibling;
      sibling;
      sibling = sibling.previousElementSibling
    ) {
      above += heightOf(sibling);
    }
    const from = top + above;
    const height = this.tagName === "P" && this.hasAttribute("data-h") ? 20 : heightOf(this);
    return { top: from, bottom: from + height, height } as DOMRect;
  });
  const real = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) =>
    element.classList.contains("scroll-clear-nav")
      ? ({ scrollMarginTop: banner } as CSSStyleDeclaration)
      : real(element, pseudo),
  );
  return seen;
}

function scrolledTo(y: number) {
  Object.defineProperty(window, "scrollY", { value: y, configurable: true, writable: true });
}

function spies() {
  const page = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
  const body = vi.fn();
  Object.defineProperty(Element.prototype, "scrollBy", { value: body, configurable: true });
  return { page, body };
}

afterEach(() => {
  vi.restoreAllMocks();
  scrolledTo(0);
  Reflect.deleteProperty(Element.prototype, "scrollBy");
  document.documentElement.style.removeProperty("overflow-anchor");
});

describe("HoldStill", () => {
  it("scrolls by a line's height as it appears above what can be seen", () => {
    layout({ top: -100 });
    scrolledTo(400);
    const { page } = spies();
    const { rerender } = render(<Page slots={[{ watch: "none", height: null }]} />);
    rerender(<Page slots={[{ watch: "line", height: 60 }]} />);
    expect(page).toHaveBeenCalledExactlyOnceWith({ top: 60, behavior: "instant" });
  });

  it("scrolls back by its height as it goes", () => {
    layout({ top: -100 });
    scrolledTo(400);
    const { page } = spies();
    const { rerender } = render(<Page slots={[{ watch: "line", height: 60 }]} />);
    rerender(<Page slots={[{ watch: "none", height: null }]} />);
    expect(page).toHaveBeenCalledExactlyOnceWith({ top: -60, behavior: "instant" });
  });

  it("scrolls nothing for a line in view", () => {
    layout({ top: 300 });
    const { page } = spies();
    const { rerender } = render(<Page slots={[{ watch: "none", height: null }]} />);
    rerender(<Page slots={[{ watch: "line", height: 60 }]} />);
    rerender(<Page slots={[{ watch: "none", height: null }]} />);
    expect(page).not.toHaveBeenCalled();
  });

  it("scrolls by the difference when a taller line replaces it", () => {
    layout({ top: -100 });
    scrolledTo(400);
    const { page } = spies();
    const { rerender } = render(<Page slots={[{ watch: "one", height: 40 }]} />);
    rerender(<Page slots={[{ watch: "two", height: 100 }]} />);
    expect(page).toHaveBeenCalledExactlyOnceWith({ top: 60, behavior: "instant" });
  });

  it("scrolls nothing while what it watches is unchanged", () => {
    layout({ top: -100 });
    scrolledTo(400);
    const { page } = spies();
    const { rerender } = render(<Page slots={[{ watch: "line", height: 60 }]} />);
    rerender(<Page slots={[{ watch: "line", height: 90 }]} />);
    expect(page).not.toHaveBeenCalled();
  });

  it("scrolls the panel's body, not the page, inside one", () => {
    layout({ top: -50 });
    const { page, body } = spies();
    const { container, rerender } = render(
      <Page inBody slots={[{ watch: "none", height: null }]} />,
    );
    const scroller = container.querySelector<HTMLElement>("[data-sheet-body]");
    if (scroller === null) throw new Error("no body");
    scroller.scrollTop = 200;
    rerender(<Page inBody slots={[{ watch: "line", height: 60 }]} />);
    expect(body).toHaveBeenCalledExactlyOnceWith({ top: 60, behavior: "instant" });
    expect(page).not.toHaveBeenCalled();
  });

  it("holds a panel's line that begins under the body's top as in view, with no banner to clear", () => {
    layout({ top: 10 });
    const { body } = spies();
    const { rerender } = render(<Page inBody slots={[{ watch: "none", height: null }]} />);
    rerender(<Page inBody slots={[{ watch: "line", height: 60 }]} />);
    expect(body).not.toHaveBeenCalled();
  });

  it("turns anchoring off while the commit measures, and back on after", () => {
    const seen = layout({ top: -100 });
    scrolledTo(400);
    spies();
    const { rerender } = render(<Page slots={[{ watch: "none", height: null }]} />);
    seen.length = 0;
    rerender(<Page slots={[{ watch: "line", height: 60 }]} />);
    // Measured on, off for the commit's own measure.
    expect(seen).toContain("none");
    expect(seen[0]).toBe("");
    expect(document.documentElement.style.getPropertyValue("overflow-anchor")).toBe("");
    expect(document.body.style.getPropertyValue("overflow-anchor")).toBe("");
  });

  it("holds a line in view behind a panel, where the page is inert", () => {
    layout({ top: 300 });
    const { page } = spies();
    const { container, rerender } = render(<Page slots={[{ watch: "none", height: null }]} />);
    container.setAttribute("inert", "");
    rerender(<Page slots={[{ watch: "line", height: 60 }]} />);
    expect(page).toHaveBeenCalledExactlyOnceWith({ top: 60, behavior: "instant" });
  });

  it("holds nothing and scrolls nothing while a leaving row's keep-still is out", () => {
    layout({ top: -100 });
    scrolledTo(400);
    const { page } = spies();
    const { rerender } = render(<Page slots={[{ watch: "none", height: null }]} />);
    const row = holdAnchoring(document.documentElement, "row");
    rerender(<Page slots={[{ watch: "line", height: 60 }]} />);
    expect(page).not.toHaveBeenCalled();
    row();
    expect(document.documentElement.style.getPropertyValue("overflow-anchor")).toBe("");
  });

  it("holds a panel's body and the page apart: a row's hold on one is not on the other", () => {
    layout({ top: -50 });
    const { body } = spies();
    const { container, rerender } = render(
      <Page inBody slots={[{ watch: "none", height: null }]} />,
    );
    const scroller = container.querySelector<HTMLElement>("[data-sheet-body]");
    if (scroller === null) throw new Error("no body");
    scroller.scrollTop = 200;
    const row = holdAnchoring(document.documentElement, "row");
    rerender(<Page inBody slots={[{ watch: "line", height: 60 }]} />);
    row();
    expect(body).toHaveBeenCalledWith({ top: 60, behavior: "instant" });
  });

  it("scrolls nothing as a pick failure arrives or leaves: that is the list's", () => {
    layout({ top: -100 });
    scrolledTo(400);
    const { page } = spies();
    const { rerender } = render(<Page slots={[{ watch: "none", height: null }]} />);
    rerender(<Page slots={[{ watch: "pick", height: 80, still: false }]} />);
    rerender(<Page slots={[{ watch: "gone", height: null, still: true }]} />);
    expect(page).not.toHaveBeenCalled();
  });

  it("gives two lines changing in one commit each its own height, and anchoring back after both", () => {
    const seen = layout({ top: -100 });
    scrolledTo(400);
    const { page } = spies();
    const { rerender } = render(
      <Page
        slots={[
          { watch: "a0", height: null },
          { watch: "b0", height: null },
        ]}
      />,
    );
    seen.length = 0;
    rerender(
      <Page
        slots={[
          { watch: "a1", height: 60 },
          { watch: "b1", height: 30 },
        ]}
      />,
    );
    expect(page.mock.calls).toEqual([
      [{ top: 60, behavior: "instant" }],
      [{ top: 30, behavior: "instant" }],
    ]);
    expect(seen[0]).toBe("");
    expect(document.documentElement.style.getPropertyValue("overflow-anchor")).toBe("");
  });
});
