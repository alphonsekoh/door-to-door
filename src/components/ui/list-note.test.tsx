// @vitest-environment jsdom
import { createRef } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ListNote, PageFailure, PanelNote } from "@/components/ui/list-note";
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
  it("shows nothing for no note, or for a failed page: its slot is there, hidden", () => {
    const { container, rerender } = render(<ListNote note={null} />);
    expect(container.firstElementChild).toBeEmptyDOMElement();
    expect(container.firstElementChild).not.toBeVisible();
    rerender(<ListNote note={more()} onRetry={() => Promise.resolve()} />);
    expect(container.firstElementChild).toBeEmptyDOMElement();
    expect(container.firstElementChild).not.toBeVisible();
  });

  it("says a failed reload as a status line with Try again, and takes no focus", () => {
    render(<ListNote note={reload()} onRetry={() => Promise.resolve()} />);
    expect(screen.getByRole("status")).toHaveTextContent("No. What is shown may be out of date.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(document.body).toHaveFocus();
  });

  it("describes each Try again by its own line, so two in one dialog can be told apart", () => {
    render(
      <>
        <ListNote note={reload()} onRetry={() => Promise.resolve()} />
        <PanelNote note={reload()} onRetry={() => Promise.resolve()} />
        <ListNote note={pick()} onRetry={() => Promise.resolve()} />
      </>,
    );
    const [own, panel, picked] = screen.getAllByRole("button", { name: "Try again" });
    expect(own).toHaveAccessibleDescription("No. What is shown may be out of date.");
    expect(panel).toHaveAccessibleDescription(
      "The list behind this panel could not be read again.",
    );
    expect(picked).toHaveAccessibleDescription("No.");
  });

  it("has no Try again where the pressed control is the retry", () => {
    render(<ListNote note={reload()} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says a failed pick as an alert with a primary Try again", () => {
    render(<ListNote note={pick()} onRetry={() => Promise.resolve()} />);
    expect(screen.getByRole("alert")).toHaveTextContent("No.");
    expect(screen.getByRole("button", { name: "Try again" })).toHaveClass("btn-primary");
    expect(screen.getByText("No.")).not.toHaveAttribute("tabindex");
  });

  it("names a failed pick's message as alertRef, which a screen can focus, and moves no focus itself", () => {
    const alertRef = createRef<HTMLParagraphElement>();
    render(<ListNote note={pick()} alertRef={alertRef} />);
    expect(alertRef.current).toBe(screen.getByText("No."));
    expect(alertRef.current).toHaveAttribute("tabindex", "-1");
    expect(document.body).toHaveFocus();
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

  it("announces a failed Try again under a pick again, keeping Try again where it is", () => {
    const { rerender } = render(<ListNote note={pick(1)} onRetry={() => Promise.resolve()} />);
    const message = screen.getByText("No.");
    const button = screen.getByRole("button", { name: "Try again" });
    rerender(<ListNote note={pick(1)} onRetry={() => Promise.resolve()} />);
    expect(screen.getByText("No.")).toBe(message);
    rerender(<ListNote note={pick(2)} onRetry={() => Promise.resolve()} />);
    expect(screen.getByText("No.")).not.toBe(message);
    expect(screen.getByRole("button", { name: "Try again" })).toBe(button);
  });

  describe("a failed pick", () => {
    function scrollSpy() {
      return vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);
    }

    it("brings its alert into view at the nearest edge, as the alert is drawn", () => {
      const scroll = scrollSpy();
      const { rerender } = render(<ListNote note={null} onRetry={() => Promise.resolve()} />);
      expect(scroll).not.toHaveBeenCalled();
      rerender(<ListNote note={pick()} onRetry={() => Promise.resolve()} />);
      expect(scroll).toHaveBeenCalledTimes(1);
      expect(scroll.mock.contexts[0]).toBe(screen.getByRole("alert"));
      expect(scroll).toHaveBeenCalledWith({ block: "nearest", behavior: "instant" });
      expect(screen.getByRole("alert")).toHaveClass("scroll-clear-nav");
      expect(screen.getByRole("button", { name: "Try again" })).toHaveClass("scroll-clear-nav");
    });

    it("scrolls again for a second failure, and not for a rerender with the same one", () => {
      const scroll = scrollSpy();
      const { rerender } = render(<ListNote note={pick(1)} onRetry={() => Promise.resolve()} />);
      rerender(<ListNote note={pick(1)} onRetry={() => Promise.resolve()} />);
      expect(scroll).toHaveBeenCalledTimes(1);
      rerender(<ListNote note={pick(2)} onRetry={() => Promise.resolve()} />);
      expect(scroll).toHaveBeenCalledTimes(2);
    });

    it.each([
      ["a wheel", () => fireEvent.wheel(document.body)],
      ["a scroll key", () => fireEvent.keyDown(document.body, { key: "PageDown" })],
      ["a touch moving", () => fireEvent.touchMove(document.body)],
    ])("does not scroll once the member has scrolled since pressing: %s", (_name, scrolls) => {
      const scroll = scrollSpy();
      const { rerender } = render(<ListNote note={null} onRetry={() => Promise.resolve()} />);
      fireEvent.change(document.body);
      scrolls();
      rerender(<ListNote note={pick()} onRetry={() => Promise.resolve()} />);
      expect(scroll).not.toHaveBeenCalled();
    });

    it("scrolls when the member scrolled before their latest change or press", () => {
      const scroll = scrollSpy();
      const { rerender } = render(<ListNote note={null} onRetry={() => Promise.resolve()} />);
      fireEvent.wheel(document.body);
      fireEvent.click(document.body);
      rerender(<ListNote note={pick()} onRetry={() => Promise.resolve()} />);
      expect(scroll).toHaveBeenCalledTimes(1);
      rerender(<ListNote note={null} onRetry={() => Promise.resolve()} />);
      fireEvent.wheel(document.body);
      fireEvent.change(document.body);
      rerender(<ListNote note={pick(2)} onRetry={() => Promise.resolve()} />);
      expect(scroll).toHaveBeenCalledTimes(2);
    });

    it("scrolls nothing for a failed reload", () => {
      const scroll = scrollSpy();
      render(<ListNote note={reload()} onRetry={() => Promise.resolve()} />);
      expect(scroll).not.toHaveBeenCalled();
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

describe("PanelNote", () => {
  it("says a failed reload and Loaded. at the top of a panel, and nothing else", () => {
    const { container, rerender } = render(<PanelNote note={null} onRetry={vi.fn()} />);
    // Mounted from the start, so the hold is there before a line arrives, but hidden.
    const slot = container.firstElementChild;
    expect(slot).not.toBeVisible();
    expect(slot).not.toHaveClass("mb-3");
    rerender(<PanelNote note={pick()} onRetry={vi.fn()} />);
    expect(slot).not.toBeVisible();
    rerender(<PanelNote note={more()} onRetry={vi.fn()} />);
    expect(slot).not.toBeVisible();
    rerender(<PanelNote note={reload()} onRetry={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "The list behind this panel could not be read again.",
    );
    expect(screen.getByRole("status")).not.toHaveTextContent("out of date");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(container.firstElementChild).toBe(slot);
    expect(slot).toHaveClass("mb-3");
    rerender(<PanelNote note={{ kind: "loaded", n: 2 }} onRetry={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent("Loaded.");
  });

  it("reads again with the same read as the list's Try again", async () => {
    const onRetry = vi.fn(() => Promise.resolve());
    render(<PanelNote note={reload()} onRetry={onRetry} />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    await act(async () => {
      await nextFrame();
    });
  });
});

describe("PageFailure", () => {
  function setup(note: HeldNote | null, attached = true) {
    const control = createRef<HTMLButtonElement>();
    const scroll = vi.fn();
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(scroll);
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

/* The slot above the rows scrolls the screen by its line's height (D-315-1). */
describe("a line above the view", () => {
  /* The slot is 200px above the view and as tall as 40px while it says something. */
  function above() {
    // jsdom's page is 0 tall, which would end every scroll at the top (#338).
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(100_000);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      if (this.hasAttribute("data-sheet-body")) return new DOMRect(0, 0, 300, 600);
      const slot = document.querySelector<HTMLElement>("#page > div");
      const tall = slot !== null && !slot.hidden ? 40 : 0;
      return this === slot ? new DOMRect(0, -200, 300, tall) : new DOMRect(0, -200 + tall, 300, 20);
    });
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) =>
      element.classList.contains("scroll-clear-nav")
        ? ({ scrollMarginTop: "56px" } as CSSStyleDeclaration)
        : real(element, pseudo),
    );
    return vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
  }

  function Page({ note, panel = false }: { note: HeldNote | null; panel?: boolean }) {
    const line = panel ? (
      <PanelNote note={note} onRetry={vi.fn()} />
    ) : (
      <ListNote note={note} onRetry={vi.fn()} />
    );
    return (
      <div id="page" {...(panel ? { "data-sheet-body": "" } : {})}>
        {line}
        <p>rows</p>
      </div>
    );
  }

  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, "scrollBy");
  });

  it("scrolls the page by the reload line's height as it comes, and takes it back as the line goes", () => {
    const scrollBy = above();
    const { rerender } = render(<Page note={null} />);
    rerender(<Page note={reload()} />);
    expect(scrollBy).toHaveBeenLastCalledWith({ top: 40, behavior: "instant" });
    rerender(<Page note={null} />);
    expect(scrollBy).toHaveBeenLastCalledWith({ top: -40, behavior: "instant" });
    expect(scrollBy).toHaveBeenCalledTimes(2);
  });

  it("scrolls nothing for a failed pick, which is the list's to bring into view", () => {
    const scrollBy = above();
    const { rerender } = render(<Page note={null} />);
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);
    rerender(<Page note={pick()} />);
    rerender(<Page note={null} />);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("scrolls nothing for a failed page, which is no line here", () => {
    const scrollBy = above();
    const { rerender } = render(<Page note={null} />);
    rerender(<Page note={more()} />);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("scrolls a panel's body, not the page, for the line at the top of the panel", () => {
    const page = above();
    const body = vi.fn();
    Object.defineProperty(Element.prototype, "scrollBy", { value: body, configurable: true });
    const { rerender } = render(<Page panel note={null} />);
    rerender(<Page panel note={reload()} />);
    expect(body).toHaveBeenCalledExactlyOnceWith({ top: 40, behavior: "instant" });
    expect(page).not.toHaveBeenCalled();
  });
});
