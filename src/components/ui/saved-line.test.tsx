// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { type ReactNode, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SavedLine } from "@/components/ui/saved-line";

const BANNER = 56;
const NAV = 64;
const LINE = 40;
let lineHeight = LINE;

/*
 * jsdom lays nothing out: every box is a stack of blocks, each as tall as its
 * `data-h` says, from `start` down, minus the page's scroll. `scrollBy` moves
 * that scroll, so a test reads where a control ends up as a browser would.
 */
let scrollY = 0;

function heightOf(element: Element): number {
  return Number(
    element.getAttribute("data-h") ?? (element.matches(".notice-info") ? lineHeight : 0),
  );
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
    const own = this.firstElementChild?.matches(".notice-info") ? lineHeight : heightOf(this);
    const hidden = this.closest("[hidden]") !== null;
    const height = hidden ? 0 : own;
    const from = top(this);
    return new DOMRect(0, from, 100, height);
  });
  const real = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) =>
    element.classList.contains("scroll-clear-nav")
      ? ({
          scrollMarginTop: `${String(BANNER)}px`,
          scrollMarginBottom: `${String(NAV)}px`,
        } as CSSStyleDeclaration)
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
  lineHeight = LINE;
  Object.defineProperty(window, "scrollY", { configurable: true, get: () => scrollY });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 700 });
  // jsdom's page is 0 tall, which would end every scroll at the top (#338).
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(100_000);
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

function top(name: string) {
  return screen.getByText(name).getBoundingClientRect().top;
}

function tops() {
  return { first: top("Add to list"), later: top("Dismiss") };
}

function lineBox() {
  return screen.getByText(/What is shown/).getBoundingClientRect();
}

/* What is at a height in the viewport, among the row's controls and its line. */
function at(y: number): string[] {
  return [...document.querySelectorAll("button, .notice-info")]
    .filter((element) => {
      const { top, bottom } = element.getBoundingClientRect();
      return top <= y && y < bottom;
    })
    .map((element) => element.textContent);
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

    it("leaves the first button where it was, the line directly above it", () => {
      layout(300);
      const { rerender } = render(<Row words={null} />);
      const before = tops();
      press("Add to list");
      rerender(<Row words={SAID} />);
      expect(tops()).toEqual(before);
      expect(lineBox().bottom).toBe(before.first);
      expect(scrollY).toBe(LINE);
    });

    it("leaves a later button where it was, the line between the buttons and directly above it", () => {
      layout(300);
      const { rerender } = render(<Row words={null} />);
      const before = tops();
      press("Dismiss");
      rerender(<Row words={SAID} />);
      const after = tops();
      expect(after.later).toBe(before.later);
      expect(lineBox().bottom).toBe(after.later);
      // The first button stays above the line, and shifts up with the rows.
      expect(after.first + 44).toBe(lineBox().top);
      expect(after.first).toBe(before.first - LINE);
      expect(scrollY).toBe(LINE);
    });

    it("nudges the line into view when it would land above the top, and the line is what lands under the old tap point", () => {
      layout(0);
      scrollY = 60;
      const { rerender } = render(<Row words={null} />);
      const before = tops();
      press("Dismiss");
      rerender(<Row words={SAID} />);
      const line = lineBox();
      expect(line.top).toBe(BANNER);
      // Held, the line would begin at 44, 12 under the banner's foot.
      expect(tops().later - before.later).toBe(12);
      expect(line.bottom).toBe(tops().later);
      expect(at(before.later)).toEqual([`${SAID} What is shown may be out of date.`]);
      expect(at(before.later + 4)).not.toContain("Add to list");
    });

    it("caps the nudge so the pressed control never ends under the nav, the control's clearance winning", () => {
      layout(0);
      lineHeight = 600;
      scrollY = 0;
      const { rerender } = render(<Row words={null} />);
      const before = tops();
      press("Dismiss");
      rerender(<Row words={SAID} />);
      // Dismiss began at 144, bottom 188: 448 above the foot of the screen less the nav (636),
      // and a line that tall wants far more than that.
      expect(tops().later).toBe(before.later + 448);
      expect(tops().later + 44).toBe(window.innerHeight - NAV);
      expect(lineBox().top).toBeLessThan(BANNER);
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

  it("holds a tap's control still though focus is on a field in the sheet it opened", () => {
    layout(300);
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const notes = document.createElement("textarea");
    dialog.append(notes);
    document.body.append(dialog);
    const { rerender } = render(<Row words={null} />);
    const before = tops();
    fireEvent.click(screen.getByText("Dismiss"), { detail: 1 });
    notes.focus();
    rerender(<Row words={SAID} />);
    expect(tops().later).toBe(before.later);
    dialog.remove();
  });

  it("scrolls nothing for a tap once focus has moved to a field outside any sheet", () => {
    const scrollBy = layout(300);
    const search = document.createElement("input");
    document.body.append(search);
    const { rerender } = render(<Row words={null} />);
    fireEvent.click(screen.getByText("Dismiss"), { detail: 1 });
    search.focus();
    rerender(<Row words={SAID} />);
    expect(scrollBy).not.toHaveBeenCalled();
    search.remove();
  });

  it("holds a tap's control still when the field already had focus at the press", () => {
    layout(300);
    const search = document.createElement("input");
    document.body.append(search);
    search.focus();
    const { rerender } = render(<Row words={null} />);
    const before = tops();
    fireEvent.click(screen.getByText("Dismiss"), { detail: 1 });
    rerender(<Row words={SAID} />);
    expect(tops().later).toBe(before.later);
    search.remove();
  });

  describe("two rows", () => {
    function Two({ upper, lower }: { upper: string | null; lower: string | null }) {
      return (
        <>
          <Row words={upper} />
          <Row words={lower} />
        </>
      );
    }
    const buttons = () => screen.getAllByText("Add to list");
    const y = (index: number) => buttons()[index]?.getBoundingClientRect().top;

    it("holds the control of the row pressed last, not the one lowest down, with one scroll", () => {
      const scrollBy = layout(300);
      const { rerender } = render(<Two upper={null} lower={null} />);
      const before = [y(0), y(1)];
      fireEvent.click(buttons()[1] ?? document.body, { detail: 1 });
      fireEvent.click(buttons()[0] ?? document.body, { detail: 1 });
      rerender(<Two upper={SAID} lower={SAID} />);
      expect(y(0)).toBe(before[0]);
      expect(scrollY).toBe(LINE);
      expect(scrollBy).toHaveBeenCalledTimes(1);
    });

    it("holds the lower row's control when it was pressed last, with one scroll", () => {
      const scrollBy = layout(300);
      const { rerender } = render(<Two upper={null} lower={null} />);
      const before = [y(0), y(1)];
      fireEvent.click(buttons()[0] ?? document.body, { detail: 1 });
      fireEvent.click(buttons()[1] ?? document.body, { detail: 1 });
      rerender(<Two upper={SAID} lower={SAID} />);
      expect(y(1)).toBe(before[1]);
      expect(scrollY).toBe(2 * LINE);
      expect(scrollBy).toHaveBeenCalledTimes(1);
    });

    it("stops the earlier row's watch of the member's scrolling when another press supersedes it", () => {
      layout(300);
      render(<Two upper={null} lower={null} />);
      fireEvent.click(buttons()[0] ?? document.body, { detail: 1 });
      const remove = vi.spyOn(document, "removeEventListener");
      fireEvent.click(buttons()[1] ?? document.body, { detail: 1 });
      expect(remove).toHaveBeenCalledWith("wheel", expect.any(Function), expect.anything());
    });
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
  describe("buttons that wrap onto lines", () => {
    // Add to list on a line of its own; Edit, Withdraw and Dismiss sharing the next one.
    const TOPS: Record<string, number> = { Add: 100, Edit: 150, Withdraw: 150, Dismiss: 150 };

    function Wrapped({ words }: { words: string | null }) {
      const ref = useRef<HTMLDivElement>(null);
      return (
        <div>
          <SavedLine words={words} controls={ref} />
          <div ref={ref}>
            {Object.keys(TOPS).map((name) => (
              <button key={name} type="button">
                {name}
              </button>
            ))}
          </div>
        </div>
      );
    }

    function stubTops(tops: Record<string, number>) {
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
        this: Element,
      ) {
        return new DOMRect(0, tops[this.textContent] ?? 0, 10, 10);
      });
    }

    it.each(["Withdraw", "Dismiss"])(
      "puts the line before the first button on %s's line, so it keeps its place along the row",
      (name) => {
        stubTops(TOPS);
        const { container } = render(<Wrapped words={null} />);
        fireEvent.click(screen.getByText(name));
        const host = container.querySelector("[data-slot-host]");
        expect(host?.nextElementSibling).toBe(screen.getByText("Edit"));
      },
    );

    it("draws in place when the pressed button shares the first button's line", () => {
      stubTops({ Add: 100, Edit: 100, Withdraw: 100, Dismiss: 150 });
      const { container } = render(<Wrapped words={null} />);
      fireEvent.click(screen.getByText("Edit"));
      expect(container.querySelector("[data-slot-host]")).toBeNull();
    });

    it("takes a button within a pixel of the pressed one's top for the same line", () => {
      stubTops({ Add: 100, Edit: 149.5, Withdraw: 150, Dismiss: 152 });
      const { container } = render(<Wrapped words={null} />);
      fireEvent.click(screen.getByText("Withdraw"));
      expect(container.querySelector("[data-slot-host]")?.nextElementSibling).toBe(
        screen.getByText("Edit"),
      );
    });

    it("goes before the pressed button itself when it begins its line", () => {
      stubTops(TOPS);
      const { container } = render(<Wrapped words={null} />);
      fireEvent.click(screen.getByText("Edit"));
      expect(container.querySelector("[data-slot-host]")?.nextElementSibling).toBe(
        screen.getByText("Edit"),
      );
    });

    it("leaves no host behind on leaving", () => {
      stubTops(TOPS);
      const { unmount } = render(<Wrapped words={null} />);
      fireEvent.click(screen.getByText("Dismiss"));
      unmount();
      expect(document.querySelector("[data-slot-host]")).toBeNull();
    });
  });
});
