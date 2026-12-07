// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HoldReorder } from "@/components/ui/hold-reorder";
import { holdAnchoring } from "@/lib/anchoring";

type Props = {
  ids: string[];
  at?: number | null;
  watch: string;
  still?: boolean;
};

function List({ ids, at = null, watch, still = true }: Props) {
  const sentence = <div key="line" tabIndex={-1} data-line="" />;
  const rows = ids.map((id) => (
    <div key={id} data-left-row={`records:${id}`} data-left-list="records">
      <button type="button">{id}</button>
    </div>
  ));
  if (at !== null) rows.splice(at, 0, sentence);
  return (
    <div data-container="">
      <HoldReorder list="records" ids={ids} at={at} watch={watch} still={still}>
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
function layout(listTop: number) {
  const state = { scrolled: 0, anchoring: [] as string[] };
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this.hasAttribute("data-sheet-body"))
      return { top: 0, bottom: 600, height: 600 } as DOMRect;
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

  it("keeps a focused row's button where it was", () => {
    const { scroll } = layout(-150);
    const { container, rerender } = render(<List ids={["a", "b", "c", "d"]} watch="one" />);
    const button = container.querySelector("[data-left-row='records:b'] button");
    if (!(button instanceof HTMLElement)) throw new Error("no button");
    button.focus();
    rerender(<List ids={["d", "a", "b", "c"]} watch="two" />);
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: 100, behavior: "instant" });
    expect(button).toHaveFocus();
  });

  it("holds the first row in view when nothing is focused and the list begins above the view", () => {
    const { scroll } = layout(-150);
    const { rerender } = render(<List ids={["a", "b", "c", "d"]} watch="one" />);
    rerender(<List ids={["d", "a", "b", "c"]} watch="two" />);
    // Row c was the first in view (a and b end above the clearance); it moved down one row.
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: 100, behavior: "instant" });
  });

  it("holds the next kept row when the first in view is dropped in the same commit", () => {
    const { scroll } = layout(-150);
    const { rerender } = render(<List ids={["a", "b", "c", "d"]} watch="one" />);
    rerender(<List ids={["d", "a", "b"]} watch="two" />);
    // Row d moves from the fourth place to the first.
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: -300, behavior: "instant" });
  });

  it("holds the first row in view, not the focus, once the sentence is gone", () => {
    const { scroll } = layout(-150);
    const { rerender, container } = render(
      <List ids={["a", "b", "c"]} at={1} watch="one" still={false} />,
    );
    sentenceOf(container).focus();
    rerender(<List ids={["c", "a", "b"]} at={null} watch="two" />);
    // No sentence now: row b, the first in view, is held, and it stays at the third place.
    expect(scroll).not.toHaveBeenCalled();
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

  it("scrolls the panel's body, not the page, inside one", () => {
    layout(-150);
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
      rerender(<Panel ids={["d", "a", "b", "c"]} watch="two" />);
      expect(body).toHaveBeenCalled();
      expect(page).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(Element.prototype, "scrollBy");
      Reflect.deleteProperty(HTMLElement.prototype, "clientHeight");
    }
  });
});
