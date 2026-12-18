// @vitest-environment jsdom
import { useLayoutEffect } from "react";
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HoldReorder } from "@/components/ui/hold-reorder";
import { holdAnchoring } from "@/lib/anchoring";

type Props = {
  ids: string[];
  at?: number | null;
  watch: string;
  still?: boolean;
  order?: string;
  /* Runs in a child's layout effect: after the snapshot, before the list's own update. */
  during?: () => void;
};

function During({ run }: { run: (() => void) | undefined }) {
  useLayoutEffect(() => run?.());
  return null;
}

function List({
  ids,
  at = null,
  watch,
  still = true,
  order = "recorded:descending",
  during,
}: Props) {
  const sentence = <div key="line" tabIndex={-1} data-line="" />;
  const rows = ids.map((id) => (
    <div key={id} data-left-row={`records:${id}`} data-left-list="records">
      <button type="button">{id}</button>
    </div>
  ));
  if (at !== null) rows.splice(at, 0, sentence);
  rows.push(<During key="during" run={during} />);
  return (
    <div data-container="">
      <HoldReorder list="records" ids={ids} at={at} watch={watch} still={still} order={order}>
        {rows}
      </HoldReorder>
    </div>
  );
}

/*
 * jsdom lays nothing out: a child of the container is 100 tall and begins at
 * `listTop` plus its place among its siblings, less how far the page has
 * scrolled, read from the DOM so a measure before a commit sees the old order.
 */
function layout(listTop: number, bodyTop = 0) {
  const state = { scrolled: 0, anchoring: [] as string[] };
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this.hasAttribute("data-sheet-body"))
      return { top: bodyTop, bottom: bodyTop + 600, height: 600 } as DOMRect;
    const child = this.closest("[data-container] > *") ?? this;
    const parent = child.parentElement;
    const index = parent === null ? 0 : Array.from(parent.children).indexOf(child);
    const top = listTop + (this.hasAttribute("data-container") ? 0 : index * 100) - state.scrolled;
    return { top, bottom: top + 100, height: 100 } as DOMRect;
  });
  const real = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) =>
    element.hasAttribute("data-left-row")
      ? ({ scrollMarginTop: "56px" } as CSSStyleDeclaration)
      : real(element, pseudo),
  );
  const scroll = vi.spyOn(window, "scrollBy").mockImplementation((options?: unknown) => {
    state.anchoring.push(document.documentElement.style.getPropertyValue("overflow-anchor"));
    if (typeof options === "object" && options !== null && "top" in options) {
      if (typeof options.top === "number") state.scrolled += options.top;
    }
  });
  return { state, scroll };
}

const topOf = (element: Element) => element.getBoundingClientRect().top;

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.style.removeProperty("overflow-anchor");
});

const sentenceOf = (container: HTMLElement) => {
  const found = container.querySelector<HTMLElement>("[data-line]");
  if (found === null) throw new Error("no sentence");
  return found;
};

describe("HoldReorder", () => {
  describe("when the order changes (#342)", () => {
    it("brings the new first row to the clearance, with anchoring off for the scroll", () => {
      const { state, scroll } = layout(-150);
      const { container, rerender } = render(<List ids={["a", "b", "c"]} watch="one" />);
      rerender(<List ids={["c", "b", "a"]} watch="one" order="door:ascending" />);
      expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: -206, behavior: "instant" });
      const first = container.querySelector("[data-left-row='records:c']");
      expect(first && topOf(first)).toBe(56);
      expect(state.anchoring).toEqual(["none"]);
      expect(document.documentElement.style.getPropertyValue("overflow-anchor")).toBe("");
    });

    it("measures from where the page was at the snapshot, not where the browser left it", () => {
      const { state, scroll } = layout(-150);
      let scrollY = 650;
      vi.spyOn(window, "scrollY", "get").mockImplementation(() => scrollY);
      const { rerender } = render(<List ids={["a", "b", "c"]} watch="one" />);
      // WebKit moves the page to the top inside the commit when anchoring goes off.
      const webkit = () => {
        scrollY = 0;
        state.scrolled = -650;
      };
      rerender(<List ids={["c", "b", "a"]} watch="one" order="door:ascending" during={webkit} />);
      // The first row sits at -150 in the snapshot's frame: 206 up to the clearance, so
      // from 0 that is 444 down.
      expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: 444, behavior: "instant" });
    });

    it("does the same when no row moved", () => {
      const { scroll } = layout(-150);
      const { rerender } = render(<List ids={["a", "b", "c"]} watch="one" />);
      rerender(<List ids={["a", "b", "c"]} watch="one" order="door:ascending" />);
      expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: -206, behavior: "instant" });
    });

    it("scrolls nothing for a list in view, and releases anchoring", () => {
      const { scroll } = layout(100);
      const { rerender } = render(<List ids={["a", "b", "c"]} watch="one" />);
      rerender(<List ids={["c", "b", "a"]} watch="one" order="door:ascending" />);
      expect(scroll).not.toHaveBeenCalled();
      expect(document.documentElement.style.getPropertyValue("overflow-anchor")).toBe("");
    });

    it("holds no place in the same commit as a poll that reorders", () => {
      const { scroll } = layout(-150);
      const { rerender } = render(<List ids={["a", "b", "c", "d"]} watch="one" still={false} />);
      rerender(<List ids={["d", "a", "b", "c"]} watch="two" order="door:ascending" />);
      expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: -206, behavior: "instant" });
    });

    it("scrolls nothing when the list was empty and still is", () => {
      const { scroll } = layout(-150);
      const { rerender } = render(<List ids={[]} watch="one" />);
      rerender(<List ids={[]} watch="one" order="door:ascending" />);
      expect(scroll).not.toHaveBeenCalled();
    });

    it("scrolls the panel's body, not the page, clearing the body's top and the row's margin", () => {
      layout(0, 0);
      const bodyScroll = vi.fn();
      const { container, rerender } = render(
        <div data-sheet-body="">
          <List ids={["a", "b"]} watch="one" />
        </div>,
      );
      const body = container.querySelector<HTMLElement>("[data-sheet-body]");
      if (body === null) throw new Error("no body");
      body.scrollBy = bodyScroll;
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
        this: Element,
      ) {
        if (this.hasAttribute("data-sheet-body"))
          return { top: 100, bottom: 700, height: 600 } as DOMRect;
        return { top: -40, bottom: 60, height: 100 } as DOMRect;
      });
      rerender(
        <div data-sheet-body="">
          <List ids={["b", "a"]} watch="one" order="door:ascending" />
        </div>,
      );
      expect(bodyScroll).toHaveBeenCalledExactlyOnceWith({ top: -196, behavior: "instant" });
    });

    it("clears a body's padding: a docked bar below and a gap above", () => {
      layout(0, 0);
      const bodyScroll = vi.fn();
      const { container, rerender } = render(
        <div data-sheet-body="" style={{ scrollPaddingTop: "8px", scrollPaddingBottom: "120px" }}>
          <List ids={["a", "b"]} watch="one" />
        </div>,
      );
      const body = container.querySelector<HTMLElement>("[data-sheet-body]");
      if (body === null) throw new Error("no body");
      body.scrollBy = bodyScroll;
      // The body runs 100 to 700 and the bar takes its last 120: the row must end by 580.
      // Rows are 100 tall, so a first row at 560 (bottom 660) is brought up by 80.
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
        this: Element,
      ) {
        if (this.hasAttribute("data-sheet-body"))
          return { top: 100, bottom: 700, height: 600 } as DOMRect;
        return { top: 560, bottom: 660, height: 100 } as DOMRect;
      });
      rerender(
        <div data-sheet-body="" style={{ scrollPaddingTop: "8px", scrollPaddingBottom: "120px" }}>
          <List ids={["b", "a"]} watch="one" order="door:ascending" />
        </div>,
      );
      // Ceiling 700 - 120 - 0 = 580, so the foot (660) is 80 too low; top clears 100 + 8 + 56.
      expect(bodyScroll).toHaveBeenCalledExactlyOnceWith({ top: 80, behavior: "instant" });
    });

    it("scrolls nothing and holds no anchoring when rows arrive in a list that had none", () => {
      const { scroll } = layout(-150);
      const { rerender } = render(<List ids={[]} watch="one" />);
      rerender(<List ids={["a", "b"]} watch="two" order="door:ascending" />);
      expect(scroll).not.toHaveBeenCalled();
      expect(document.documentElement.style.getPropertyValue("overflow-anchor")).toBe("");
    });
  });

  it("keeps a focused sentence where it was when a row crosses it upward", () => {
    const { state, scroll } = layout(-150);
    const { container, rerender } = render(
      <List ids={["a", "b", "c", "d"]} at={2} watch="one" still={false} />,
    );
    sentenceOf(container).focus();
    const before = topOf(sentenceOf(container));
    // Row c crosses the sentence to the top; d stays, so holding the first row in view would differ.
    rerender(<List ids={["c", "a", "b", "d"]} at={3} watch="two" />);
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: 100, behavior: "instant" });
    expect(topOf(sentenceOf(container))).toBe(before);
    expect(sentenceOf(container)).toHaveFocus();
    expect(state.anchoring).toEqual(["none"]);
    expect(document.documentElement.style.getPropertyValue("overflow-anchor")).toBe("");
  });

  const buttonOf = (container: HTMLElement, id: string) => {
    const button = container.querySelector(`[data-left-row='records:${id}'] button`);
    if (!(button instanceof HTMLElement)) throw new Error("no button");
    return button;
  };

  it("keeps a focused staying row's button where it was, not the first staying row in view", () => {
    const { scroll } = layout(-150);
    const { container, rerender } = render(
      <List ids={["a", "b", "c", "d", "e", "f"]} watch="one" />,
    );
    const button = buttonOf(container, "e");
    button.focus();
    // a is dropped and d moves to the end: c, the first in view, goes up one row, e two.
    rerender(<List ids={["b", "c", "e", "f", "d"]} watch="two" />);
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: -200, behavior: "instant" });
    expect(button).toHaveFocus();
  });

  it("holds the next staying row when a focused row's control moved with it", () => {
    const { scroll } = layout(-150);
    const { container, rerender } = render(<List ids={["a", "b", "c", "d", "e"]} watch="one" />);
    const button = buttonOf(container, "c");
    button.focus();
    // c, the focused row, goes to the end; d, the next staying row in view, goes up one row.
    rerender(<List ids={["a", "b", "d", "e", "c"]} watch="two" />);
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: -100, behavior: "instant" });
    expect(button).toHaveFocus();
  });

  it("holds the first row in view when nothing is focused and the list begins above the view", () => {
    const { scroll } = layout(-150);
    const { rerender } = render(<List ids={["a", "b", "c", "d"]} watch="one" />);
    rerender(<List ids={["d", "a", "b", "c"]} watch="two" />);
    // Row c was the first in view (a and b end above the clearance); it moved down one row.
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: 100, behavior: "instant" });
  });

  it("holds the first row in view that stayed when the one before it moves down", () => {
    const { state, scroll } = layout(-150);
    const { container, rerender } = render(<List ids={["a", "b", "c", "d", "e"]} watch="one" />);
    const d = buttonOf(container, "d").closest("[data-left-row]");
    if (d === null) throw new Error("no row");
    const before = topOf(d);
    // c, the first in view, goes to the end, so the page would follow it 200 down: d is held instead.
    rerender(<List ids={["a", "b", "d", "e", "c"]} watch="two" />);
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: -100, behavior: "instant" });
    expect(state.scrolled).toBe(-100);
    expect(topOf(d)).toBe(before);
  });

  it("holds the first row in view that stayed when the one before it moves up", () => {
    const { scroll } = layout(-150);
    const { container, rerender } = render(<List ids={["a", "b", "c", "d", "e"]} watch="one" />);
    const d = buttonOf(container, "d").closest("[data-left-row]");
    if (d === null) throw new Error("no row");
    const before = topOf(d);
    // c, the first in view, goes to the top; d does not move, so there is nothing to scroll back.
    rerender(<List ids={["c", "a", "b", "d", "e"]} watch="two" />);
    expect(topOf(d)).toBe(before);
    expect(scroll).not.toHaveBeenCalled();
  });

  it("holds the next whole staying row, not a sliver under the head", () => {
    // Row c shows 2px above the clearance (56).
    const { state, scroll } = layout(-146);
    const { container, rerender } = render(<List ids={["a", "b", "c", "d", "e"]} watch="one" />);
    const e = buttonOf(container, "e").closest("[data-left-row]");
    if (e === null) throw new Error("no row");
    const before = topOf(e);
    // d, the row below c, moves to the end: holding c would let e rise a full row.
    rerender(<List ids={["a", "b", "c", "e", "d"]} watch="two" />);
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: -100, behavior: "instant" });
    expect(state.scrolled).toBe(-100);
    expect(topOf(e)).toBe(before);
  });

  it("holds a sliver under the head when no staying row is wholly in view", () => {
    const { scroll } = layout(-146);
    const { rerender } = render(<List ids={["a", "b", "c", "d"]} watch="one" />);
    // c is the only staying row in view (d, which moves to the top, is not one).
    rerender(<List ids={["d", "a", "b", "c"]} watch="two" />);
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: 100, behavior: "instant" });
  });

  it("holds the next staying row when the first in view is dropped in the same commit", () => {
    const { scroll } = layout(-150);
    const { rerender } = render(<List ids={["a", "b", "c", "d", "e"]} watch="one" />);
    // c is dropped and e moves to the top; d, the next in view, goes up one row.
    rerender(<List ids={["e", "b", "d"]} watch="two" />);
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: -100, behavior: "instant" });
  });

  it("holds nothing when no row in view stayed", () => {
    const { scroll } = layout(-150);
    const { rerender } = render(<List ids={["a", "b", "c", "d"]} watch="one" />);
    // c is dropped, and d, the only other row in view, moves to the top.
    rerender(<List ids={["d", "a", "b"]} watch="two" />);
    expect(scroll).not.toHaveBeenCalled();
  });

  it("holds the first row in view, not the focus, once the sentence is gone", () => {
    const { scroll } = layout(-150);
    const { rerender, container } = render(
      <List ids={["a", "b", "c", "d"]} at={1} watch="one" still={false} />,
    );
    sentenceOf(container).focus();
    rerender(<List ids={["b", "c", "d", "a"]} at={null} watch="two" />);
    // No sentence now: b, the first in view that stayed, goes from the third place to the first.
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: -200, behavior: "instant" });
  });

  it("holds nothing when the list begins in view and nothing is focused", () => {
    const { scroll } = layout(100);
    const { rerender } = render(<List ids={["a", "b", "c"]} watch="one" />);
    rerender(<List ids={["c", "a", "b"]} watch="two" />);
    expect(scroll).not.toHaveBeenCalled();
  });

  it("holds nothing while what it watches is unchanged", () => {
    const { scroll } = layout(-150);
    const { rerender } = render(<List ids={["a", "b", "c", "d"]} watch="one" />);
    rerender(<List ids={["d", "a", "b", "c"]} watch="one" />);
    expect(scroll).not.toHaveBeenCalled();
  });

  it("holds nothing when the change was asked for", () => {
    const { scroll } = layout(-150);
    const { rerender } = render(<List ids={["a", "b", "c", "d"]} watch="one" />);
    rerender(<List ids={["d", "a", "b", "c"]} watch="two" still={false} />);
    expect(scroll).not.toHaveBeenCalled();
  });

  it("holds nothing when rows are only added or dropped", () => {
    const { scroll } = layout(-150);
    const { rerender } = render(<List ids={["a", "b", "c", "d"]} watch="one" />);
    rerender(<List ids={["x", "a", "b", "d"]} watch="two" />);
    expect(scroll).not.toHaveBeenCalled();
  });

  it("holds nothing when no row is drawn to measure from", () => {
    const { scroll } = layout(-150);
    const { rerender } = render(<List ids={[]} watch="one" />);
    rerender(<List ids={["a"]} watch="two" />);
    expect(scroll).not.toHaveBeenCalled();
  });

  it("stands aside while a row's keep-still holds the page", () => {
    const { scroll } = layout(-150);
    const { rerender } = render(<List ids={["a", "b", "c", "d"]} watch="one" />);
    const release = holdAnchoring(document.documentElement, "row");
    rerender(<List ids={["d", "a", "b", "c"]} watch="two" />);
    release();
    expect(scroll).not.toHaveBeenCalled();
  });

  it("scrolls the panel's body, not the page, by what moved from the body's own top", () => {
    layout(-50, 80);
    const page = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    const body = vi.fn();
    Object.defineProperty(Element.prototype, "scrollBy", { value: body, configurable: true });
    try {
      const Panel = ({ ids, watch }: { ids: string[]; watch: string }) => (
        <div data-sheet-body="">
          <List ids={ids} watch={watch} />
        </div>
      );
      const { rerender } = render(<Panel ids={["a", "b", "c", "d"]} watch="one" />);
      Object.defineProperty(HTMLElement.prototype, "clientHeight", {
        value: 600,
        configurable: true,
      });
      // From the body's top (80) b is the first in view; an origin of 0 would have held a.
      // d comes to the top and x between a and b: a goes down one row, b two.
      rerender(<Panel ids={["d", "a", "x", "b", "c"]} watch="two" />);
      expect(body).toHaveBeenCalledExactlyOnceWith({ top: 200, behavior: "instant" });
      expect(page).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(Element.prototype, "scrollBy");
      Reflect.deleteProperty(HTMLElement.prototype, "clientHeight");
    }
  });
});
