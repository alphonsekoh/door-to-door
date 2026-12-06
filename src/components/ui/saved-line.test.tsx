// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { type ReactNode, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SavedLine } from "@/components/ui/saved-line";

const BANNER = 56;
const LINE = 40;

/*
 * jsdom lays nothing out: every box is a stack of blocks, each as tall as its
 * `data-h` says, from `start` down, minus the page's scroll. `scrollBy` moves
 * that scroll, so a test reads where a control ends up as a browser would.
 */
let scrollY = 0;

function heightOf(element: Element): number {
  return Number(element.getAttribute("data-h") ?? (element.matches(".notice-info") ? LINE : 0));
}

function layout(start: number) {
  const top = (element: Element): number => {
    let above = 0;
    for (const block of document.querySelectorAll("[data-h], .notice-info")) {
      if (block === element || block.contains(element)) continue;
      const order = element.compareDocumentPosition(block);
      const hidden = block.closest("[hidden]") !== null;
      if (order & Node.DOCUMENT_POSITION_PRECEDING && !hidden) {
        above += heightOf(block);
      }
    }
    return start + above - scrollY;
  };
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const own = this.firstElementChild?.matches(".notice-info") ? LINE : heightOf(this);
    const hidden = this.closest("[hidden]") !== null;
    const height = hidden ? 0 : own;
    const from = top(this);
    return new DOMRect(0, from, 100, height);
  });
  const real = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) =>
    element.classList.contains("scroll-clear-nav")
      ? ({ scrollMarginTop: `${String(BANNER)}px` } as CSSStyleDeclaration)
      : real(element, pseudo),
  );
  return vi.spyOn(window, "scrollBy").mockImplementation((options?: unknown) => {
    if (typeof options === "object" && options !== null && "top" in options) {
      scrollY += Number(options.top);
    }
  });
}

beforeEach(() => {
  scrollY = 0;
  Object.defineProperty(window, "scrollY", { configurable: true, get: () => scrollY });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 700 });
});

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, "scrollY");
  document.documentElement.style.removeProperty("overflow-anchor");
  document.body.style.removeProperty("overflow-anchor");
});

function Block({ height }: { height: number }) {
  return <div data-h={height} />;
}

function Row({
  words,
  controls = true,
  swap = false,
  after,
}: {
  words: string | null;
  controls?: boolean;
  swap?: boolean;
  after?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div>
      <Block height={50} />
      <Block height={50} />
      <SavedLine words={words} controls={ref} />
      {controls ? (
        <div ref={ref}>
          <button key={swap ? "b" : "a"} type="button" data-h="44">
            Add to list
          </button>
          <button type="button" data-h="44">
            Dismiss
          </button>
        </div>
      ) : null}
      {after}
    </div>
  );
}

const SAID = "Marked done.";

function tops() {
  return {
    first: screen.getByText("Add to list").getBoundingClientRect().top,
    later: screen.getByText("Dismiss").getBoundingClientRect().top,
    row: screen
      .getByText("Add to list")
      .closest("div")
      ?.parentElement?.firstElementChild?.getBoundingClientRect().top,
  };
}

describe("SavedLine", () => {
  it("is not drawn with nothing to say", () => {
    const { container } = render(<Row words={null} />);
    expect(container.querySelector("p")).toBeNull();
    expect(container.querySelector("[hidden]")).not.toBeNull();
  });

  it("says what was done and that what is shown may be out of date, as a plain line", () => {
    render(<Row words={SAID} />);
    const line = screen.getByText(`${SAID} What is shown may be out of date.`);
    expect(line).toHaveClass("notice-info");
    expect(line).not.toHaveAttribute("role");
    expect(line).not.toHaveAttribute("tabindex");
    expect(line.querySelector("button, a, input")).toBeNull();
  });

  describe.each([
    ["a tap", false],
    ["a key press", true],
  ])("after %s", (_name, byKey) => {
    function press(name: string) {
      const button = screen.getByText(name);
      if (byKey) button.focus();
      // A key press clicks with no pointer, so detail 0.
      fireEvent.click(button, { detail: byKey ? 0 : 1 });
    }

    it.each(["Add to list", "Dismiss"])(
      "leaves %s exactly where it was, and the rows above shift up",
      (name) => {
        layout(300);
        const { rerender } = render(<Row words={null} />);
        const before = tops();
        press(name);
        rerender(<Row words={SAID} />);
        const after = tops();
        expect(after.first).toBe(before.first);
        expect(after.later).toBe(before.later);
        expect(after.row).toBe((before.row ?? 0) - LINE);
        expect(scrollY).toBe(LINE);
      },
    );

    it("nudges the line into view when it would land above the top, and the control moves down by exactly that", () => {
      layout(0);
      scrollY = 10;
      const { rerender } = render(<Row words={null} />);
      const before = tops();
      press("Dismiss");
      rerender(<Row words={SAID} />);
      const line = screen.getByText(/What is shown/);
      expect(line.getBoundingClientRect().top).toBe(BANNER);
      // The line's top was the first control's, 90; held, it would be 50, 6 under the banner's foot.
      const nudge = 6;
      expect(tops().later - before.later).toBe(nudge);
    });
  });

  it("scrolls nothing when the member scrolled since the press", () => {
    const scrollBy = layout(300);
    const { rerender } = render(<Row words={null} />);
    fireEvent.click(screen.getByText("Dismiss"));
    fireEvent.wheel(document);
    rerender(<Row words={SAID} />);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("does not take a click outside the controls for a press", () => {
    const scrollBy = layout(300);
    const { rerender } = render(
      <Row words={null} after={<button type="button">Elsewhere</button>} />,
    );
    fireEvent.click(screen.getByText("Dismiss"));
    fireEvent.wheel(document);
    fireEvent.click(screen.getByText("Elsewhere"));
    fireEvent.click(document);
    rerender(<Row words={SAID} after={<button type="button">Elsewhere</button>} />);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("scrolls nothing after a key press once focus is on something else", () => {
    const scrollBy = layout(300);
    const field = document.createElement("input");
    document.body.append(field);
    const { rerender } = render(<Row words={null} />);
    fireEvent.click(screen.getByText("Dismiss"), { detail: 0 });
    field.focus();
    rerender(<Row words={SAID} />);
    expect(scrollBy).not.toHaveBeenCalled();
    field.remove();
  });

  it("holds a tap's control still though focus is on the sheet it opened, which is closing", () => {
    layout(300);
    const dialog = document.createElement("div");
    dialog.tabIndex = -1;
    document.body.append(dialog);
    const { rerender } = render(<Row words={null} />);
    const before = tops();
    fireEvent.click(screen.getByText("Dismiss"), { detail: 1 });
    dialog.focus();
    rerender(<Row words={SAID} />);
    expect(tops().later).toBe(before.later);
    dialog.remove();
  });

  it("scrolls nothing for a tap once its control has gone off the screen", () => {
    const scrollBy = layout(2000);
    const { rerender } = render(<Row words={null} />);
    fireEvent.click(screen.getByText("Dismiss"), { detail: 1 });
    rerender(<Row words={SAID} />);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("holds nothing by a pressed control that left with the change", () => {
    const scrollBy = layout(300);
    const { rerender } = render(<Row words={null} />);
    fireEvent.click(screen.getByText("Add to list"));
    rerender(<Row words={SAID} swap />);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("keeps the first control still when the press was never seen", () => {
    layout(300);
    const { rerender } = render(<Row words={null} />);
    const before = tops();
    rerender(<Row words={SAID} />);
    expect(tops().first).toBe(before.first);
  });

  it("scrolls nothing for a row with no controls to be at", () => {
    const scrollBy = layout(300);
    const { rerender } = render(<Row words={null} controls={false} />);
    rerender(<Row words={SAID} controls={false} />);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("scrolls once for a line, not again for a render that changes nothing", () => {
    const scrollBy = layout(300);
    const { rerender } = render(<Row words={null} />);
    fireEvent.click(screen.getByText("Dismiss"));
    rerender(<Row words={SAID} />);
    rerender(<Row words={SAID} />);
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });

  it("stops watching the member's scrolling once the line is drawn, and on leaving", () => {
    const remove = vi.spyOn(document, "removeEventListener");
    layout(300);
    const { rerender, unmount } = render(<Row words={null} />);
    fireEvent.click(screen.getByText("Dismiss"));
    rerender(<Row words={SAID} />);
    expect(remove).toHaveBeenCalledWith("wheel", expect.any(Function), expect.anything());
    unmount();
  });
});
