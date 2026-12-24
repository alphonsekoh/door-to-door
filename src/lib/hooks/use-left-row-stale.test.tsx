// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HoldStill } from "@/components/ui/hold-still";
import { LeftLine, withLeftLine } from "@/components/ui/left-line";
import { ListNote } from "@/components/ui/list-note";
import { useLeftRow } from "@/lib/hooks/use-left-row";
import type { HeldNote } from "@/lib/lists/held";
import { leftRowAttr } from "@/lib/lists/left-row";
import { focusDropped } from "../../../test/focus-dropped";

type Step = {
  /* Whether the row says it is a row of the list, so a sentence can find what it replaces. */
  marked?: boolean;
  /* The re-read failed before the later read that drops the row. */
  failed?: boolean;
  /* Drawn in a panel's body, which scrolls instead of the page. */
  panel?: boolean;
  /* A second line, below the list, that clears in the same commit or stays through it. */
  below?: "goes" | "stays";
  /* Something else that scrolls in the commit that clears the line, before the sentence is drawn. */
  between?: () => void;
};

function Between({ cleared, run }: { cleared: boolean; run: () => void }) {
  useLayoutEffect(() => {
    if (cleared) run();
  }, [cleared, run]);
  return null;
}

/*
 * A list whose row "b" saved a change and whose re-read failed (D-315-5), with a line above it.
 * `land` is the later read: the row goes and the line is cleared in one commit (#349).
 */
function Screen({ marked = true, failed = true, panel = false, below, between }: Step) {
  const rows = useLeftRow();
  const [ids, setIds] = useState(["a", "b", "c"]);
  const [line, setLine] = useState(true);
  const [saved, setSaved] = useState(true);
  const gone = rows.placed("list", ids);
  return (
    <div {...(panel ? { "data-sheet-body": "" } : {})}>
      <button
        type="button"
        onClick={() => {
          rows.leave({ list: "list", id: "b", at: 1 }, "Done b.");
          if (failed) rows.failed();
        }}
      >
        Save
      </button>
      <button
        type="button"
        onClick={() => {
          setIds((now) => now.filter((id) => id !== "b"));
        }}
      >
        Drop
      </button>
      <button
        type="button"
        onClick={() => {
          setLine(false);
        }}
      >
        Clear
      </button>
      <button
        type="button"
        onClick={() => {
          setIds((now) => now.filter((id) => id !== "b"));
          setLine(false);
          if (below === "goes") setSaved(false);
        }}
      >
        Land
      </button>
      <button
        type="button"
        onClick={() => {
          setSaved(false);
        }}
      >
        Clear below
      </button>
      <HoldStill watch={line} still open={line}>
        <p>reload</p>
      </HoldStill>
      {between === undefined ? null : <Between cleared={!line} run={between} />}
      <ul>
        {withLeftLine(
          ids,
          gone,
          (id) => id,
          (id) => (
            <li {...(marked ? leftRowAttr("list", id) : {})}>row {id}</li>
          ),
          (left) => (
            <LeftLine rows={rows} left={left} />
          ),
        )}
      </ul>
      {below !== undefined ? (
        <HoldStill watch={saved} still open={saved}>
          <p>saved</p>
        </HoldStill>
      ) : null}
    </div>
  );
}

/* Two groups; "x" holds rows "b" and "c", and both go, so the sentence stands where "x" was. */
function Grouped() {
  const rows = useLeftRow();
  const [ids, setIds] = useState(["b", "c"]);
  const [line, setLine] = useState(true);
  const groups = ids.length === 0 ? ["y"] : ["x", "y"];
  return (
    <div>
      {["b", "c"].map((id, at) => (
        <button
          key={id}
          type="button"
          onClick={() => {
            rows.leave({ list: "group:x", id, at }, `Done ${id}.`);
            rows.failed();
          }}
        >
          Save {id}
        </button>
      ))}
      <button
        type="button"
        onClick={() => {
          setIds([]);
          setLine(false);
        }}
      >
        Land
      </button>
      <HoldStill watch={line} still open={line}>
        <p>reload</p>
      </HoldStill>
      <ul>
        {withLeftLine(
          groups,
          rows.placed("groups", groups),
          (group) => group,
          (group) => (
            <li {...leftRowAttr("groups", group)}>
              group {group}
              <ul>
                {(group === "x" ? ids : []).map((id) => (
                  <li key={id} {...leftRowAttr("group:x", id)}>
                    row {id}
                  </li>
                ))}
              </ul>
            </li>
          ),
          (left) => (
            <LeftLine rows={rows} left={left} />
          ),
        )}
      </ul>
    </div>
  );
}

/* A list whose rows are not drawn while a pick's failure stands in their place (D-301-4). */
function Undrawn() {
  const rows = useLeftRow();
  const [ids, setIds] = useState(["a", "b", "c"]);
  const [line, setLine] = useState(true);
  const [drawn, setDrawn] = useState(true);
  const gone = rows.placed("list", ids);
  return (
    <div>
      <button
        type="button"
        onClick={() => {
          rows.leave({ list: "list", id: "b", at: 1 }, "Done b.");
          rows.failed();
        }}
      >
        Save b
      </button>
      <button
        type="button"
        onClick={() => {
          setIds(["a", "c"]);
          setDrawn(false);
        }}
      >
        Fail the pick
      </button>
      <button
        type="button"
        onClick={() => {
          rows.leave({ list: "list", id: "c", at: 1 }, "Done c.");
        }}
      >
        Save c
      </button>
      <button
        type="button"
        onClick={() => {
          setIds(["a"]);
          setLine(false);
          setDrawn(true);
        }}
      >
        Land
      </button>
      <HoldStill watch={line} still open={line}>
        <p>reload</p>
      </HoldStill>
      {drawn ? (
        <ul>
          {withLeftLine(
            ids,
            gone,
            (id) => id,
            (id) => (
              <li {...leftRowAttr("list", id)}>row {id}</li>
            ),
            (left) => (
              <LeftLine rows={rows} left={left} />
            ),
          )}
        </ul>
      ) : null}
    </div>
  );
}

/*
 * A scroll the page is at, and the boxes of a page where the line is 40 tall and row b 200. Its
 * sentence is 30 tall in a box of 50. Boxes are where they stand in the view.
 */
function page({
  row = [-300, -100] as [number, number],
  scrollY = 1000,
  /* The line below the list, when there is one. */
  saved = [-50, -10] as [number, number],
  /* Where a panel's body starts. */
  bodyTop = 0,
  /* How far the page scrolls with the line and the row, and once they have gone. */
  ends = [100000, 100000] as [number, number],
}) {
  const lineOpen = () => document.querySelector("div.scroll-clear-nav:not([hidden])") !== null;
  const end = () => ends[lineOpen() ? 0 : 1];
  let scrolled = scrollY;
  // A browser lowers the scroll of a page that got shorter than it.
  const read = () => (scrolled = Math.min(scrolled, end()));
  Object.defineProperty(window, "scrollY", { get: read, configurable: true });
  Object.defineProperty(document.documentElement, "scrollHeight", {
    get: () => end() + window.innerHeight,
    configurable: true,
  });
  const scrollBy = vi
    .spyOn(window, "scrollBy")
    .mockImplementation((options?: ScrollToOptions | number) => {
      if (typeof options === "object") scrolled += options.top ?? 0;
    });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    let top = 0;
    let bottom = 0;
    if (this.hasAttribute("data-sheet-body")) [top, bottom] = [bodyTop, bodyTop + 600];
    else if (this.tagName === "UL") [top, bottom] = [lineOpen() ? -460 : -500, 5000];
    else if (this.hasAttribute("hidden")) [top, bottom] = [-500, -500];
    else if (this.textContent.startsWith("reload")) [top, bottom] = [-500, -460];
    else if (this.textContent.startsWith("saved")) [top, bottom] = saved;
    else if (this.textContent.startsWith("row b")) [top, bottom] = row;
    else if (this.textContent.startsWith("group x")) [top, bottom] = [-400, -100];
    else if (this.textContent.startsWith("Done"))
      [top, bottom] = [row[0], row[0] + (this.tagName === "P" ? 30 : 50)];
    return { top, bottom, height: bottom - top } as DOMRect;
  });
  return { scrollBy, at: read };
}

/* What a sentence must clear at the top of the page: the banner and the sync row. */
function clearing(top: string) {
  const real = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) =>
    element.hasAttribute("data-left-line")
      ? ({ scrollMarginTop: top } as CSSStyleDeclaration)
      : real(element, pseudo),
  );
}

/* A panel body scrolled to 1000, which can scroll as far as `end`. */
function panelBody(end = 100000) {
  const body = (): HTMLElement => {
    const found = document.querySelector<HTMLElement>("[data-sheet-body]");
    if (found === null) throw new Error("no panel");
    return found;
  };
  const scrollBy = vi.fn((options: ScrollToOptions) => {
    body().scrollTop += options.top ?? 0;
  });
  Element.prototype.scrollBy = scrollBy as Element["scrollBy"];
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
    value: end + 600,
    configurable: true,
  });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { value: 600, configurable: true });
  return scrollBy;
}

describe("a row replaced by its sentence in a commit where a line changes (#349)", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    Reflect.deleteProperty(window, "scrollY");
    Reflect.deleteProperty(document.documentElement, "scrollHeight");
    Reflect.deleteProperty(Element.prototype, "scrollBy");
    Reflect.deleteProperty(HTMLElement.prototype, "scrollHeight");
    Reflect.deleteProperty(HTMLElement.prototype, "clientHeight");
  });

  function press(name: string) {
    act(() => {
      screen.getByText(name).click();
    });
  }

  it("holds what the member sees by the row's loss as well as the line's, in one frame", () => {
    const view = page({});
    render(<Screen />);
    press("Save");
    press("Land");
    // The line: 40 above the view. The row (200 tall) became a 50px sentence: 150 more.
    expect(view.scrollBy).toHaveBeenCalledTimes(2);
    expect(view.scrollBy).toHaveBeenNthCalledWith(1, { top: -40, behavior: "instant" });
    expect(view.scrollBy).toHaveBeenNthCalledWith(2, { top: -150, behavior: "instant" });
    expect(view.at()).toBe(810);
  });

  it("holds it too while a line below the sentence has yet to run its own hold", () => {
    const view = page({});
    render(<Screen below="goes" />);
    press("Save");
    press("Land");
    // Both lines (40 each) and the row's loss (150).
    expect(view.at()).toBe(1000 - 40 - 40 - 150);
  });

  it("holds by the whole group's loss when the sentence replaces the group", () => {
    const view = page({});
    render(<Grouped />);
    press("Save b");
    press("Save c");
    press("Land");
    // The line, and the group (300 tall) that became a 50px sentence.
    expect(view.at()).toBe(1000 - 40 - 250);
  });

  it("does not scroll past the page's end for a sentence taller than its row", () => {
    const view = page({ row: [-300, -280] });
    // The page ends at the 960 the line's hold leaves it at.
    Object.defineProperty(document.documentElement, "scrollHeight", {
      value: 960 + window.innerHeight,
      configurable: true,
    });
    render(<Screen />);
    press("Save");
    press("Land");
    expect(view.scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -40, behavior: "instant" });
  });

  it("holds nothing for a row that began in view, as it moves nothing above", () => {
    const view = page({ row: [200, 400] });
    render(<Screen />);
    press("Save");
    press("Land");
    // Only the line, above the view, is held.
    expect(view.scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -40, behavior: "instant" });
  });

  it("holds a row that began just above the view, though the line's own hold has scrolled past it", () => {
    const view = page({ row: [-30, 170] });
    render(<Screen />);
    press("Save");
    press("Land");
    expect(view.at()).toBe(1000 - 40 - 150);
  });

  it("holds a row that began under the banner, as hidden as one above the view", () => {
    clearing("56px");
    const view = page({ row: [20, 220] });
    render(<Screen />);
    press("Save");
    press("Land");
    expect(view.at()).toBe(1000 - 40 - 150);
  });

  it("counts what the browser moved a page left too short: the member is not moved twice", () => {
    // 40 from its end, and 190 shorter once the line and the row's loss are gone.
    const view = page({ ends: [1040, 850] });
    render(<Screen />);
    press("Save");
    press("Land");
    expect(view.at()).toBe(1000 - 40 - 150);
  });

  it("leaves alone what else scrolled in the commit, for a row that began in view", () => {
    const view = page({ row: [200, 400] });
    const between = () => {
      window.scrollBy({ top: -100 });
    };
    render(<Screen between={between} />);
    press("Save");
    press("Land");
    expect(view.at()).toBe(1000 - 40 - 100);
  });

  it("is over with its commit: a line cleared straight after is judged from where that left the page", () => {
    // In view at 810, where the row's hold leaves the page, but above the 1000 it was at before.
    const view = page({ saved: [90, 130] });
    render(<Screen below="stays" />);
    press("Save");
    act(() => {
      flushSync(() => {
        screen.getByText("Land").click();
      });
      expect(view.at()).toBe(810);
      flushSync(() => {
        screen.getByText("Clear below").click();
      });
    });
    expect(screen.getByText("saved").parentElement).not.toBeVisible();
    expect(view.at()).toBe(810);
  });

  it("holds nothing for a sentence by another row's height, whose own was never drawn", () => {
    const view = page({});
    render(<Undrawn />);
    press("Save b");
    press("Fail the pick");
    press("Save c");
    press("Land");
    expect(screen.getByText("Done c.")).toBeInTheDocument();
    expect(view.at()).toBe(1000 - 40);
  });

  it("holds nothing when no line changed with it: the browser anchors that on its own", () => {
    const view = page({});
    render(<Screen />);
    press("Save");
    press("Drop");
    expect(view.scrollBy).not.toHaveBeenCalled();
  });

  it("holds nothing for a row the re-read did not fail (it is held by its press)", () => {
    const view = page({});
    render(<Screen failed={false} />);
    press("Save");
    press("Land");
    expect(view.scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -40, behavior: "instant" });
  });

  it("holds nothing for a row the page does not mark, which it cannot measure", () => {
    const view = page({});
    render(<Screen marked={false} />);
    press("Save");
    press("Land");
    expect(view.scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -40, behavior: "instant" });
  });

  it("does not carry the commit into a later one: a line cleared after the sentence is held alone", () => {
    const view = page({});
    render(<Screen />);
    press("Save");
    press("Drop");
    press("Clear");
    expect(view.scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -40, behavior: "instant" });
  });

  it("holds a panel's body, not the page, when the list is drawn in one", () => {
    page({});
    const scrollBy = panelBody();
    const { container } = render(<Screen panel />);
    const body = container.firstElementChild as HTMLElement;
    body.scrollTop = 1000;
    press("Save");
    press("Land");
    expect(scrollBy).toHaveBeenCalledWith({ top: -150, behavior: "instant" });
    expect(body.scrollTop).toBe(810);
  });

  /* What a panel's body at 1000 is scrolled to as the row's sentence lands in it. */
  function landedInPanel(end?: number): number {
    panelBody(end);
    const { container } = render(<Screen panel />);
    const body = container.firstElementChild as HTMLElement;
    body.scrollTop = 1000;
    press("Save");
    press("Land");
    return body.scrollTop;
  }

  it("holds a row above the top of a panel that starts lower than the screen", () => {
    page({ row: [50, 250], bodyTop: 100 });
    expect(landedInPanel()).toBe(1000 - 40 - 150);
  });

  it("holds nothing for a row in view at a panel's top, where no banner covers it", () => {
    clearing("56px");
    page({ row: [20, 220] });
    expect(landedInPanel()).toBe(1000 - 40);
  });

  it("does not scroll a panel past its own end, however long the page behind it", () => {
    page({ row: [-300, -280] });
    // The body ends at the 960 the line's hold leaves it at.
    expect(landedInPanel(960)).toBe(960);
  });
});

/* The same list under its own line, whose Try again is the read that drops the row. */
function Retried({ answer, panel }: { answer: Promise<void>; panel: boolean }) {
  const rows = useLeftRow();
  const [ids, setIds] = useState(["a", "b", "c"]);
  const [note, setNote] = useState<HeldNote>({
    kind: "failed",
    read: "reload",
    message: "No.",
    n: 1,
  });
  return (
    <div
      // As `Sheet`'s body does (D-350-4).
      {...(panel
        ? {
            "data-sheet-body": "",
            onFocus: (event) => {
              event.target.scrollIntoView({ block: "nearest" });
            },
          }
        : {})}
    >
      <button
        type="button"
        onClick={() => {
          rows.leave({ list: "list", id: "b", at: 1 }, "Done b.");
          rows.failed("reload");
        }}
      >
        Save
      </button>
      <ListNote
        note={note}
        onRetry={async () => {
          await answer;
          setIds((now) => now.filter((id) => id !== "b"));
          setNote({ kind: "loaded", n: 2 });
        }}
      />
      <ul>
        {withLeftLine(
          ids,
          rows.placed("list", ids),
          (id) => id,
          (id) => (
            <li {...leftRowAttr("list", id)}>row {id}</li>
          ),
          (left) => (
            <LeftLine rows={rows} left={left} />
          ),
        )}
      </ul>
    </div>
  );
}

describe("a row replaced by its sentence as Try again is answered (#349)", () => {
  const LOADED_AT = 500;

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    Reflect.deleteProperty(window, "scrollY");
    Reflect.deleteProperty(document.documentElement, "scrollHeight");
    Reflect.deleteProperty(HTMLElement.prototype, "scrollTop");
    Reflect.deleteProperty(HTMLElement.prototype, "scrollHeight");
    Reflect.deleteProperty(Element.prototype, "scrollBy");
  });

  /* The line is 40 tall, "Loaded." 20, the row 200 and its sentence 50, all above a page at 1000. */
  function layout({ loadedInView = false } = {}) {
    let scrolled = 1000;
    Object.defineProperty(window, "scrollY", { get: () => scrolled, configurable: true });
    Object.defineProperty(document.documentElement, "scrollHeight", {
      value: 100000,
      configurable: true,
    });
    // A panel's body scrolls in the page's place, from the same position.
    Object.defineProperty(HTMLElement.prototype, "scrollTop", {
      get: () => scrolled,
      configurable: true,
    });
    const scrollBy = (options?: ScrollToOptions | number) => {
      if (typeof options === "object") scrolled += options.top ?? 0;
    };
    vi.spyOn(window, "scrollBy").mockImplementation(scrollBy);
    Element.prototype.scrollBy = scrollBy;
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      value: 100000,
      configurable: true,
    });
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      if (this.textContent === "Loaded." && !loadedInView) scrolled = LOADED_AT;
    });
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const loaded = screen.queryByText("Loaded.") !== null;
      let top = 0;
      let height = 0;
      if (this.hasAttribute("data-sheet-body"))
        return { top: 0, bottom: 600, height: 600 } as DOMRect;
      if (this.tagName === "UL") [top, height] = [LOADED_AT + (loaded ? 20 : 40), 5000];
      else if (this.textContent.startsWith("No.")) [top, height] = [LOADED_AT, 40];
      else if (this.textContent === "Loaded.") [top, height] = [LOADED_AT, 20];
      else if (this.textContent.startsWith("row b")) [top, height] = [700, 200];
      else if (this.textContent === "Done b.") [top, height] = [680, 50];
      return { top: top - scrolled, bottom: top - scrolled + height, height } as DOMRect;
    });
    return () => scrolled;
  }

  async function retry({
    focused,
    scrolledOn,
    panel = false,
  }: {
    focused: boolean;
    scrolledOn: boolean;
    panel?: boolean;
  }) {
    let answer: () => void = () => undefined;
    render(
      <Retried
        panel={panel}
        answer={
          new Promise((resolve) => {
            answer = resolve;
          })
        }
      />,
    );
    act(() => {
      screen.getByText("Save").click();
    });
    const again = screen.getByRole("button", { name: "Try again" });
    if (focused) again.focus();
    act(() => {
      again.click();
    });
    await focusDropped();
    if (scrolledOn) document.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
    await act(async () => {
      answer();
      await Promise.resolve();
    });
    expect(screen.getByText("Done b.")).toBeInTheDocument();
  }

  it("leaves the page at Loaded., which took the press's focus, for a member who read on", async () => {
    const at = layout();
    await retry({ focused: true, scrolledOn: true });
    expect(screen.getByText("Loaded.")).toHaveFocus();
    expect(at()).toBe(LOADED_AT);
  });

  it("leaves it there after a tap that focused nothing, when no scroll was seen", async () => {
    const at = layout();
    await retry({ focused: false, scrolledOn: false });
    expect(at()).toBe(LOADED_AT);
  });

  it("leaves a panel at Loaded. too, whose own focus handler scrolls to it", async () => {
    const at = layout();
    await retry({ focused: true, scrolledOn: true, panel: true });
    expect(screen.getByText("Loaded.")).toHaveFocus();
    expect(at()).toBe(LOADED_AT);
  });

  it("holds the row when Loaded. was not scrolled to: a tap, then the member read on", async () => {
    const at = layout();
    await retry({ focused: false, scrolledOn: true });
    // "Loaded." is 20 shorter than the line, and the sentence 150 shorter than the row.
    expect(at()).toBe(1000 - 20 - 150);
  });

  it("holds the row when bringing Loaded. into view moved nothing", async () => {
    const at = layout({ loadedInView: true });
    await retry({ focused: true, scrolledOn: true });
    expect(at()).toBe(1000 - 20 - 150);
  });
});
