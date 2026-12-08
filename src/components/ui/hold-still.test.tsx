// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { createRef, type RefObject } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

/*
 * A page and a panel body taller than their views (jsdom's `scrollHeight` is 0, which would end every
 * scroll at the top), and a `scrollBy` that moves the scroll, as a second hold in a commit reads it.
 */
function spies() {
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(100_000);
  const page = vi.spyOn(window, "scrollBy").mockImplementation((options?: unknown) => {
    if (typeof options === "object" && options !== null && "top" in options) {
      scrolledTo(window.scrollY + Number(options.top));
    }
  });
  const body = vi.fn(function (this: Element, options: ScrollToOptions) {
    this.scrollTop += options.top ?? 0;
  });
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

/*
 * A live model, for what a commit does to a scroll: blocks stacked from the top of the scroller, each as
 * tall as its `data-h` says (a slot as its line), a box's viewport top is its content top less the scroll,
 * and the scroll is held at the scroller's end, which moves with the content. `scrollBy` moves it; a
 * browser that moves the page inside a commit (WebKit, once `<body>` has `overflow-anchor: none`) is on
 * when `moves` is set.
 */
describe("at the page's end and in one commit (#338)", () => {
  const VIEW = 700;
  const BODY = 600;
  let y = 0;
  let moves = false;
  let moved = false;
  let panel = false;

  type Item =
    { gap: number } | { control: true } | { watch: string; height: number | null; keep?: true };

  const container = () => document.querySelector<HTMLElement>("#live");
  const blocks = () => Array.from(container()?.children ?? []);
  const blockHeight = (block: Element) =>
    block instanceof HTMLElement && block.hidden
      ? 0
      : Number((block.firstElementChild ?? block).getAttribute("data-h") ?? 0);
  const total = () => blocks().reduce((sum, block) => sum + blockHeight(block), 0);
  const end = () => Math.max(0, total() - (panel ? BODY : VIEW));
  const scroll = () => {
    if (moves && !moved && document.body.style.getPropertyValue("overflow-anchor") === "none") {
      moved = true;
      y = 0;
    }
    return Math.min(y, end());
  };
  const moveBy = (options: ScrollToOptions) => {
    y = Math.min(Math.max(0, scroll() + (options.top ?? 0)), end());
  };

  function model() {
    Object.defineProperty(window, "scrollY", { configurable: true, get: scroll });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: VIEW });
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(total);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(BODY);
    vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(function (this: Element) {
      return this.hasAttribute("data-sheet-body") ? scroll() : 0;
    });
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      if (this.hasAttribute("data-sheet-body")) return new DOMRect(0, 0, 300, BODY);
      const block = blocks().find((one) => one.contains(this));
      if (block === undefined) return new DOMRect();
      let top = -scroll();
      for (const before of blocks()) {
        if (before === block) break;
        top += blockHeight(before);
      }
      const own = this === block ? blockHeight(block) : Number(this.getAttribute("data-h") ?? 0);
      const shown = this === block || blockHeight(block) > 0;
      return new DOMRect(0, top, 300, shown ? own : 0);
    });
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) =>
      element.classList.contains("scroll-clear-nav")
        ? ({ scrollMarginTop: "56px", scrollMarginBottom: "64px" } as CSSStyleDeclaration)
        : real(element, pseudo),
    );
    const page = vi.spyOn(window, "scrollBy").mockImplementation((options?: unknown) => {
      if (typeof options === "object" && options !== null) moveBy(options);
    });
    const body = vi.fn(function (options: ScrollToOptions) {
      moveBy(options);
    });
    Object.defineProperty(Element.prototype, "scrollBy", { value: body, configurable: true });
    return { page, body };
  }

  function Live({
    items,
    inert = false,
    control,
  }: {
    items: Item[];
    inert?: boolean;
    control?: RefObject<HTMLButtonElement | null>;
  }) {
    return (
      <div
        id="live"
        {...(panel ? { "data-sheet-body": "" } : {})}
        {...(inert ? { inert: true } : {})}
      >
        {items.map((item, index) => {
          if ("gap" in item) return <div key={index} data-h={item.gap} />;
          if ("control" in item) {
            return (
              <button key={index} ref={control} type="button" data-h="44">
                Remove
              </button>
            );
          }
          return (
            <HoldStill
              key={index}
              watch={item.watch}
              still
              open={item.height !== null}
              keep={item.keep === undefined ? undefined : () => control?.current ?? null}
            >
              {lineOf(item.height)}
            </HoldStill>
          );
        })}
        <div data-h="2000" />
      </div>
    );
  }

  const line = (watch: string, height: number | null, keep?: true): Item =>
    keep === undefined ? { watch, height } : { watch, height, keep };

  beforeEach(() => {
    y = 0;
    moves = false;
    moved = false;
    panel = false;
  });

  it("scrolls nothing for a line going above the view with the page at its end: the browser clamped it", () => {
    const { page } = model();
    y = 1384;
    const { rerender } = render(<Live items={[line("on", 84)]} />);
    rerender(<Live items={[line("off", null)]} />);
    expect(window.scrollY).toBe(1300);
    expect(page).not.toHaveBeenCalled();
  });

  it("scrolls only what the clamp left for a line going near the end", () => {
    const { page } = model();
    y = 1355;
    const { rerender } = render(<Live items={[line("on", 84)]} />);
    rerender(<Live items={[line("off", null)]} />);
    expect(page).toHaveBeenCalledExactlyOnceWith({ top: -29, behavior: "instant" });
    expect(window.scrollY).toBe(1271);
  });

  it("scrolls nothing for two lines going in one commit at the end", () => {
    const { page } = model();
    y = 1384;
    const { rerender } = render(<Live items={[line("a", 60), line("b", 24)]} />);
    rerender(<Live items={[line("a2", null), line("b2", null)]} />);
    expect(page).not.toHaveBeenCalled();
    expect(window.scrollY).toBe(1300);
  });

  it("ends the page at where the member was less both lines, the second hold not reading the first's scroll as a clamp", () => {
    const { page } = model();
    y = 1330;
    const { rerender } = render(<Live items={[line("a", 60), line("b", 24)]} />);
    rerender(<Live items={[line("a2", null), line("b2", null)]} />);
    expect(page.mock.calls).toEqual([
      [{ top: -30, behavior: "instant" }],
      [{ top: -24, behavior: "instant" }],
    ]);
    expect(window.scrollY).toBe(1246);
  });

  it("gives two lines away from the end each its own change", () => {
    const { page } = model();
    y = 1000;
    const { rerender } = render(<Live items={[line("a", 60), line("b", 24)]} />);
    rerender(<Live items={[line("a2", null), line("b2", null)]} />);
    expect(page.mock.calls).toEqual([
      [{ top: -60, behavior: "instant" }],
      [{ top: -24, behavior: "instant" }],
    ]);
    expect(window.scrollY).toBe(916);
  });

  it("undoes the browser's own move inside the commit: the page ends at where the member was plus the change", () => {
    moves = true;
    const { page } = model();
    y = 1000;
    const { rerender } = render(<Live items={[line("a", null)]} />);
    rerender(<Live items={[line("a1", 60)]} />);
    expect(page).toHaveBeenCalledExactlyOnceWith({ top: 1060, behavior: "instant" });
    expect(window.scrollY).toBe(1060);
  });

  it("judges a second line against the view the member left, not the one the browser moved it to", () => {
    moves = true;
    const { page } = model();
    y = 1000;
    // The second line's place, 500 down, is above 1000 and in view from 0.
    const items = (a: string, aHeight: number | null, b: string, bHeight: number | null) => [
      line(a, aHeight),
      { gap: 440 },
      line(b, bHeight),
    ];
    const { rerender } = render(<Live items={items("a0", null, "b0", null)} />);
    rerender(<Live items={items("a1", 60, "b1", 30)} />);
    expect(window.scrollY).toBe(1090);
    expect(page).toHaveBeenCalledTimes(2);
  });

  it("scrolls nothing for a line in view, though the browser moved the page in its commit", () => {
    moves = true;
    const { page } = model();
    y = 1000;
    const { rerender } = render(<Live items={[{ gap: 1300 }, line("a0", null)]} />);
    rerender(<Live items={[{ gap: 1300 }, line("a1", 40)]} />);
    expect(page).not.toHaveBeenCalled();
  });

  it("scrolls a panel's body by its own scroll at its end, and the page not at all", () => {
    panel = true;
    const { page, body } = model();
    y = 1484;
    const { rerender } = render(<Live items={[line("on", 84)]} />);
    rerender(<Live items={[line("off", null)]} />);
    expect(body).not.toHaveBeenCalled();
    expect(page).not.toHaveBeenCalled();
  });

  it("scrolls a panel's body only what its own clamp left", () => {
    panel = true;
    const { page, body } = model();
    y = 1455;
    const { rerender } = render(<Live items={[line("on", 84)]} />);
    rerender(<Live items={[line("off", null)]} />);
    expect(body).toHaveBeenCalledExactlyOnceWith({ top: -29, behavior: "instant" });
    expect(page).not.toHaveBeenCalled();
  });

  it("leaves a kept control where it was, then a line below it scrolls only its own change from there", () => {
    moves = true;
    const { page } = model();
    const control = createRef<HTMLButtonElement>();
    y = 400;
    // A locked page holds a line below the control too: it is in view, and nobody can scroll it.
    const items = (a: string, aHeight: number | null, b: string, bHeight: number | null) => [
      { gap: 500 },
      line(a, aHeight, true),
      { control: true as const },
      line(b, bHeight),
    ];
    const { rerender } = render(
      <Live inert control={control} items={items("a0", null, "b0", null)} />,
    );
    const before = control.current?.getBoundingClientRect().top;
    rerender(<Live inert control={control} items={items("a1", 60, "b1", 30)} />);
    // The browser moved the page to 0: the control is put back (a nudge of 16 brings the line in view).
    expect(page.mock.calls).toEqual([
      [{ top: 444, behavior: "instant" }],
      [{ top: 30, behavior: "instant" }],
    ]);
    expect(before).toBe(100);
    expect(control.current?.getBoundingClientRect().top).toBe(86);
  });

  it("puts a kept control back in the commit's frame when the browser moved the page between two snapshots", () => {
    moves = true;
    const { page } = model();
    const control = createRef<HTMLButtonElement>();
    y = 400;
    const items = (l: string, lHeight: number | null, s: string, sHeight: number | null) => [
      line(l, lHeight),
      { gap: 500 },
      line(s, sHeight, true),
      { control: true as const },
    ];
    const { rerender } = render(<Live control={control} items={items("l0", null, "s0", null)} />);
    const before = control.current?.getBoundingClientRect().top;
    rerender(<Live control={control} items={items("l1", 60, "s1", 40)} />);
    expect(before).toBe(100);
    expect(control.current?.getBoundingClientRect().top).toBe(100);
    expect(page).toHaveBeenCalled();
  });

  it("measures a commit from its own start once one whose line was in view has ended", () => {
    const { page } = model();
    y = 400;
    const { rerender } = render(<Live items={[{ gap: 500 }, line("a0", null)]} />);
    rerender(<Live items={[{ gap: 500 }, line("a1", 60)]} />);
    expect(page).not.toHaveBeenCalled();
    y = 900;
    rerender(<Live items={[{ gap: 500 }, line("a2", null)]} />);
    expect(page).toHaveBeenCalledExactlyOnceWith({ top: -60, behavior: "instant" });
  });
});
