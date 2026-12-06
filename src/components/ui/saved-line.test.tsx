// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { SavedLine } from "@/components/ui/saved-line";

let scroll: MockInstance<Element["scrollIntoView"]>;

beforeEach(() => {
  scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);
  // jsdom lays nothing out: every box is on screen.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 100, 100, 40),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

function Row({ words, controls = true }: { words: string | null; controls?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div>
      <SavedLine words={words} controls={ref} />
      {controls ? (
        <div ref={ref}>
          <button type="button">Mark done</button>
        </div>
      ) : null}
    </div>
  );
}

describe("SavedLine", () => {
  it("is not drawn with nothing to say", () => {
    const { container } = render(<Row words={null} />);
    expect(container.querySelector("p")).toBeNull();
    expect(container.querySelector("[hidden]")).not.toBeNull();
    expect(scroll).not.toHaveBeenCalled();
  });

  it("says what was done and that what is shown may be out of date, as a plain line", () => {
    render(<Row words="Marked done." />);
    const line = screen.getByText("Marked done. What is shown may be out of date.");
    expect(line).toHaveClass("notice-info");
    expect(line).not.toHaveAttribute("role");
    expect(line).not.toHaveAttribute("tabindex");
    expect(line.querySelector("button, a, input")).toBeNull();
  });

  it("brings the line, then the controls under it, into view while the member is at them", () => {
    const { rerender } = render(<Row words={null} />);
    rerender(<Row words="Marked done." />);
    const line = screen.getByText(/Marked done\./);
    expect(scroll.mock.contexts).toEqual([line, screen.getByRole("button").parentElement]);
    expect(scroll).toHaveBeenCalledWith({ block: "nearest", behavior: "instant" });
  });

  it("scrolls once for a line, not again for a render that changes nothing", () => {
    const { rerender } = render(<Row words={null} />);
    rerender(<Row words="Marked done." />);
    rerender(<Row words="Marked done." />);
    expect(scroll).toHaveBeenCalledTimes(2);
  });

  it("scrolls again for new words, and not as the line goes", () => {
    const { rerender } = render(<Row words={null} />);
    rerender(<Row words="Marked done." />);
    rerender(<Row words="Reopened." />);
    expect(scroll).toHaveBeenCalledTimes(4);
    rerender(<Row words={null} />);
    expect(scroll).toHaveBeenCalledTimes(4);
  });

  it("scrolls nothing once focus is on something else", () => {
    const field = document.createElement("input");
    document.body.append(field);
    field.focus();
    const { rerender } = render(<Row words={null} />);
    rerender(<Row words="Marked done." />);
    expect(scroll).not.toHaveBeenCalled();
    field.remove();
  });

  it("scrolls nothing for a row with no controls to be at", () => {
    const { rerender } = render(<Row words={null} controls={false} />);
    rerender(<Row words="Marked done." controls={false} />);
    expect(scroll).not.toHaveBeenCalled();
  });
});
