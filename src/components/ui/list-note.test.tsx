// @vitest-environment jsdom
import { createRef } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ListNote, PageFailure } from "@/components/ui/list-note";
import type { HeldNote } from "@/lib/lists/held";
import { focusDropped, pressByKey } from "../../../test/focus-dropped";
import { nextFrame } from "../../../test/next-frame";

const reload = (n = 1): HeldNote => ({ kind: "failed", read: "reload", message: "No.", n });
const pick = (n = 1): HeldNote => ({ kind: "failed", read: "pick", message: "No.", n });
const more = (n = 1): HeldNote => ({ kind: "failed", read: "more", message: "No.", n });

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ListNote", () => {
  it("draws nothing for no note, or for a failed page", () => {
    const { container, rerender } = render(<ListNote note={null} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<ListNote note={more()} onRetry={() => Promise.resolve()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("says a failed reload as a status line with Try again, and takes no focus", () => {
    render(<ListNote note={reload()} onRetry={() => Promise.resolve()} />);
    expect(screen.getByRole("status")).toHaveTextContent("No. What is shown may be out of date.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(document.body).toHaveFocus();
  });

  it("has no Try again where the pressed control is the retry", () => {
    render(<ListNote note={reload()} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says a failed pick as an alert with a primary Try again", () => {
    render(<ListNote note={pick()} onRetry={() => Promise.resolve()} />);
    expect(screen.getByRole("alert")).toHaveTextContent("No.");
    expect(screen.getByRole("button", { name: "Try again" })).toHaveClass("btn-primary");
  });

  it("says Loaded.", () => {
    render(<ListNote note={{ kind: "loaded", n: 1 }} />);
    expect(screen.getByRole("status")).toHaveTextContent("Loaded.");
  });

  it("is a new status node for each failure", () => {
    const { rerender } = render(<ListNote note={reload(1)} />);
    const first = screen.getByRole("status");
    rerender(<ListNote note={reload(1)} />);
    expect(screen.getByRole("status")).toBe(first);
    rerender(<ListNote note={reload(2)} />);
    expect(screen.getByRole("status")).not.toBe(first);
  });

  it("reads Loading and is disabled while it reads, then gives focus back to itself on a failure", async () => {
    const user = userEvent.setup();
    let finish: () => void = () => undefined;
    const onRetry = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    render(<ListNote note={reload()} onRetry={onRetry} />);
    await pressByKey(user, screen.getByRole("button", { name: "Try again" }));
    const busy = screen.getByRole("button", { name: "Loading…" });
    expect(busy).toBeDisabled();
    await focusDropped();
    act(() => {
      finish();
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Try again" })).toHaveFocus();
    });
  });

  it("gives focus to Loaded. when the read answered", async () => {
    const user = userEvent.setup();
    const view = render(<ListNote note={reload()} onRetry={() => Promise.resolve()} />);
    const onRetry = () => {
      view.rerender(<ListNote note={{ kind: "loaded", n: 2 }} onRetry={onRetry} />);
      return nextFrame();
    };
    view.rerender(<ListNote note={reload()} onRetry={onRetry} />);
    await pressByKey(user, screen.getByRole("button", { name: "Try again" }));
    await act(async () => {
      await nextFrame();
    });
    expect(screen.getByText("Loaded.")).toHaveFocus();
  });
});

describe("PageFailure", () => {
  function setup(note: HeldNote | null, attached = true) {
    const control = createRef<HTMLButtonElement>();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    // jsdom lays nothing out: the button is on screen.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 100, 100, 40),
    );
    const view = render(
      <div>
        {attached ? <button ref={control}>Show more</button> : null}
        <PageFailure note={note} control={control} />
      </div>,
    );
    return { view, control, scroll };
  }

  it("says a failed page under the button and draws nothing otherwise", () => {
    const { view } = setup(null);
    expect(screen.queryByRole("status")).toBeNull();
    view.unmount();
    setup(reload());
    expect(screen.queryByRole("status")).toBeNull();
    setup(more());
    expect(screen.getByRole("status")).toHaveTextContent("Could not load more.");
  });

  it("brings the line into view while the member is still at the button", () => {
    const { scroll } = setup(more());
    expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
  });

  it("does not scroll when focus has moved on", () => {
    const field = document.createElement("input");
    document.body.append(field);
    field.focus();
    const { scroll } = setup(more());
    expect(scroll).not.toHaveBeenCalled();
    field.remove();
  });

  it("does not scroll with no button to be at", () => {
    const { scroll } = setup(more(), false);
    expect(scroll).not.toHaveBeenCalled();
  });
});
