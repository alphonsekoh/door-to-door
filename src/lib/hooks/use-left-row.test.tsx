import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, type RefObject, useState } from "react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { LeftLine, withLeftLine } from "@/components/ui/left-line";
import { heldForRow } from "@/lib/anchoring";
import { useLeftRow } from "@/lib/hooks/use-left-row";
import { useModal } from "@/lib/hooks/use-modal";
import { leftRowAttr } from "@/lib/lists/left-row";
import { focusDropped, pressByKey } from "../../../test/focus-dropped";

type Answer = () => void;
type Held = { answer: Answer; reread: Answer };

/* A step of the flow, and the continuation it releases, which runs a microtask later. */
async function flush(step: () => void): Promise<void> {
  await act(async () => {
    step();
    await Promise.resolve();
  });
}

/* What a row's sheet is: a modal that takes focus, and stays drawn while `active` is false, as one animating out does. */
function Dialog({
  active,
  onConfirm,
  onCancel,
}: {
  active: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { overlay, panel } = useModal(onCancel, undefined, active);
  return (
    <div ref={overlay}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-label="Sheet">
        <button type="button" onClick={onConfirm}>
          Confirm
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/* A modal that names `returnFocus` and goes as the list drops its row, as a sheet does. */
function Modal({ returnFocus }: { returnFocus: RefObject<HTMLElement | null> }) {
  const { overlay, panel } = useModal(() => undefined, undefined, true, returnFocus);
  return (
    <div ref={overlay}>
      <div ref={panel} role="dialog" aria-label="Open" tabIndex={-1} />
    </div>
  );
}

/* A list of two rows. Done is disabled while its change is out, and when the
   change is answered the row leaves, or stays with `stays`. */
function List({
  stays = false,
  refuses = false,
  unpressed = false,
  slow = false,
  fails = false,
  givesBack = false,
  held,
  inSheet = false,
  clearsAfterPress = false,
  replaced = false,
  together = false,
  table = false,
  modal = false,
  dropsToo,
  start = ["a", "b", "c"],
  sheet = [],
  holder = false,
}: {
  /* The rows whose Done opens a sheet that confirms the change, as a row's Withdraw does. */
  sheet?: string[];
  /* The list sits in an element that holds focus, as a panel a tap focused does. */
  holder?: boolean;
  /* Rows and the sentence are table rows, as a wide list's are. */
  table?: boolean;
  /* A modal is open until the row is dropped, returning focus to the sentence. */
  modal?: boolean;
  /* The list sits in a `data-scroll-together` wrapper, as an emptied list's sentence and line do. */
  together?: boolean;
  /* The read that drops the row drops this one too. */
  dropsToo?: string;
  start?: string[];
  stays?: boolean;
  /* The list was read again, as a re-sent read does, not patched. */
  replaced?: boolean;
  /* Said as a refusal with the row kept, and nothing drawn until a re-read drops it. */
  refuses?: boolean;
  /* Left by what the member did not press, as a poll's read does. */
  unpressed?: boolean;
  /* The re-read after the change is out until the test answers it. */
  slow?: boolean;
  /* The re-read fails: nothing is drawn, and the list says so. */
  fails?: boolean;
  /* The failure path gives the press back, as the screens' do. */
  givesBack?: boolean;
  held: Held;
  inSheet?: boolean;
  /* As a screen's press site does: `clear` straight after `notePress`. */
  clearsAfterPress?: boolean;
}) {
  const rows = useLeftRow();
  const [ids, setIds] = useState(start);
  const [busy, setBusy] = useState(false);
  const [remounted, setRemounted] = useState(0);
  const [dialog, setDialog] = useState<{ id: string; at: number; active: boolean } | null>(null);
  const gone = rows.placed("list", ids);

  async function done(id: string, at: number, confirmed = false): Promise<void> {
    if (!unpressed && !confirmed) rows.notePress();
    if (clearsAfterPress && !confirmed) rows.clear();
    if (sheet.includes(id) && !confirmed) {
      setDialog({ id, at, active: true });
      return;
    }
    setBusy(true);
    await new Promise<void>((resolve) => {
      held.answer = resolve;
    });
    rows.leave(
      { list: "list", id, at, ...(replaced ? { replaced: true as const } : {}) },
      `Done ${id}.`,
    );
    if (confirmed) setDialog((open) => open && { ...open, active: false });
    if (slow) {
      await new Promise<void>((resolve) => {
        held.reread = resolve;
      });
    }
    if (fails) {
      rows.failed();
      if (givesBack) rows.giveBack();
    } else if (refuses) {
      // The re-read kept the row, and the list says so.
      rows.landed("list", ids);
    } else if (stays) rows.arrived(1, null);
    else setIds((current) => current.filter((other) => other !== id && other !== dropsToo));
    setBusy(false);
  }

  return (
    <div>
      {modal && ids.includes("b") ? <Modal returnFocus={rows.line} /> : null}
      <button type="button">Elsewhere</button>
      <button
        type="button"
        onKeyDown={() => {
          rows.notePress();
        }}
        onClick={() => {
          rows.notePress();
        }}
      >
        Outside
      </button>
      <button
        type="button"
        onClick={() => {
          rows.clear();
        }}
      >
        Clear
      </button>
      <button
        type="button"
        onClick={() => {
          setIds((current) => [...current, "z"]);
        }}
      >
        Append
      </button>
      <button
        type="button"
        onClick={() => {
          setIds((current) => ["y", ...current]);
        }}
      >
        Prepend
      </button>
      <button
        type="button"
        onClick={() => {
          setIds((current) => current.filter((other) => other !== "b"));
        }}
      >
        Drop b
      </button>
      <button
        type="button"
        onClick={() => {
          setRemounted((count) => count + 1);
        }}
      >
        Remount
      </button>
      {dialog === null ? null : (
        <Dialog
          active={dialog.active}
          onConfirm={() => void done(dialog.id, dialog.at, true)}
          onCancel={() => {
            setDialog(null);
          }}
        />
      )}
      <button
        type="button"
        onClick={() => {
          setDialog({ id: "other", at: 0, active: true });
        }}
      >
        Edit other
      </button>
      <button
        type="button"
        onClick={() => {
          setDialog(null);
        }}
      >
        Drop dialog
      </button>
      <div
        {...(holder ? { tabIndex: -1, "data-testid": "holder" } : {})}
        {...(together ? { "data-scroll-together": "" } : {})}
      >
        {table ? (
          <table>
            <thead>
              <tr>
                <th>Name</th>
              </tr>
            </thead>
            <tbody>
              {withLeftLine(
                ids,
                gone,
                (id) => id,
                (id, at) => (
                  <tr {...leftRowAttr("list", id)}>
                    <td>
                      {id}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void done(id, at)}
                        aria-label={`Done ${id}`}
                      >
                        Done
                      </button>
                    </td>
                  </tr>
                ),
                (left) => (
                  <LeftLine rows={rows} left={left} as="tr" />
                ),
              )}
            </tbody>
          </table>
        ) : (
          <ul key={remounted} {...(inSheet ? { "data-sheet-body": "" } : {})}>
            {withLeftLine(
              ids,
              gone,
              (id) => id,
              (id, at) => (
                <li {...leftRowAttr("list", id)}>
                  {id}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void done(id, at)}
                    aria-label={`Done ${id}`}
                  >
                    Done
                  </button>
                </li>
              ),
              (left) => (
                <LeftLine rows={rows} left={left} />
              ),
            )}
          </ul>
        )}
      </div>
    </div>
  );
}

function setup(
  props: {
    stays?: boolean;
    refuses?: boolean;
    unpressed?: boolean;
    slow?: boolean;
    fails?: boolean;
    givesBack?: boolean;
    inSheet?: boolean;
    clearsAfterPress?: boolean;
    replaced?: boolean;
    together?: boolean;
    table?: boolean;
    modal?: boolean;
    dropsToo?: string;
    start?: string[];
    sheet?: string[];
    holder?: boolean;
  } = {},
) {
  const held = { answer: () => undefined, reread: () => undefined };
  render(<List {...props} held={held} />);
  return held;
}

/* What the list draws, in order: its rows by id, the sentence by its words. */
function order(): string[] {
  return screen
    .getAllByRole("listitem")
    .map((item) => item.querySelector("p")?.textContent ?? item.firstChild?.textContent ?? "");
}

describe("useLeftRow", () => {
  it("takes focus, as the sentence is drawn, when the pressed control has gone", async () => {
    const user = userEvent.setup();
    const held = setup();
    await pressByKey(user, screen.getByRole("button", { name: "Done a" }));
    await focusDropped();

    act(() => {
      held.answer();
    });
    const line = await screen.findByRole("status");
    expect(line).toHaveTextContent("Done a.");
    expect(line).toHaveFocus();
    expect(line).toHaveAttribute("tabindex", "-1");
    // Where `a` was: before the row that followed it.
    expect(line.closest("li")?.nextElementSibling).toHaveTextContent("b");
    expect(line.closest("li")?.previousElementSibling).toBeNull();
  });

  it("is a new node each time, so it is read out again", async () => {
    const user = userEvent.setup();
    const held = setup();
    // Both leave after the last row, so the sentence has the same place twice.
    await pressByKey(user, screen.getByRole("button", { name: "Done c" }));
    await focusDropped();
    act(() => {
      held.answer();
    });
    const first = await screen.findByRole("status");

    await pressByKey(user, screen.getByRole("button", { name: "Done b" }));
    await focusDropped();
    act(() => {
      held.answer();
    });
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("Done b.");
    });
    expect(screen.getByRole("status")).not.toBe(first);
    expect(first).not.toBeInTheDocument();
  });

  it("gives focus back to the control, not the sentence, when the row stays", async () => {
    const user = userEvent.setup();
    const held = setup({ stays: true });
    const button = screen.getByRole("button", { name: "Done a" });
    await pressByKey(user, button);
    await focusDropped();

    act(() => {
      held.answer();
    });
    // Its row is still drawn, so the sentence has no place yet.
    await waitFor(() => {
      expect(button).toHaveFocus();
    });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("moves nothing when focus was moved while the change was out", async () => {
    const user = userEvent.setup();
    const held = setup();
    await pressByKey(user, screen.getByRole("button", { name: "Done a" }));
    await focusDropped();
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
    await user.click(elsewhere);

    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    expect(elsewhere).toHaveFocus();
  });

  it("moves nothing after a press that focused no control, as an iPhone tap does", async () => {
    const held = setup();
    fireEvent.click(screen.getByRole("button", { name: "Done a" }));
    expect(document.body).toHaveFocus();

    act(() => {
      held.answer();
    });
    const line = await screen.findByRole("status");
    expect(line).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("goes when cleared", async () => {
    const held = setup();
    fireEvent.click(screen.getByRole("button", { name: "Done a" }));
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByRole("status")).toBeNull();
  });
});

/*
 * A row opened a sheet, and its change closed it: the sentence takes focus as it is drawn,
 * tapped or keyed, whether the re-read lands while the closing sheet is still on screen or
 * after it (D-350-1).
 */
describe("useLeftRow after a sheet opened from the row", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const confirm = () => {
    fireEvent.click(screen.getByRole("button", { name: "Confirm", hidden: true }));
  };
  const dialog = () => screen.getByRole("dialog", { name: "Sheet", hidden: true });

  /* A tap on Done opens the sheet; a tap on Confirm saves it, and the sheet starts to leave. */
  async function tappedThrough(props: Parameters<typeof setup>[0] = {}, row = "a") {
    const held = setup({ sheet: [row], slow: true, ...props });
    fireEvent.click(screen.getByRole("button", { name: `Done ${row}` }));
    expect(dialog()).toHaveFocus();
    confirm();
    await flush(() => {
      held.answer();
    });
    return held;
  }

  it("takes focus, with no scroll of its own, when the re-read lands as the closing sheet is still mounted", async () => {
    const focused = vi.spyOn(HTMLElement.prototype, "focus");
    const held = await tappedThrough();
    // The sheet let go as its exit started, though a tap gave it nothing to return to.
    expect(dialog()).toBeInTheDocument();
    expect(document.body).toHaveFocus();

    focused.mockClear();
    await flush(() => {
      held.reread();
    });
    const line = await screen.findByRole("status");
    expect(line).toHaveFocus();
    expect(focused.mock.contexts).toEqual([line]);
    expect(focused).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });

  it("takes focus when the re-read lands after the sheet has gone", async () => {
    const held = await tappedThrough();
    fireEvent.click(screen.getByRole("button", { name: "Drop dialog" }));
    expect(screen.queryByRole("dialog", { hidden: true })).toBeNull();
    await flush(() => {
      held.reread();
    });
    expect(await screen.findByRole("status")).toHaveFocus();
  });

  it("takes focus after a key press, as it did", async () => {
    const user = userEvent.setup();
    const held = setup({ sheet: ["a"], slow: true });
    const opener = screen.getByRole("button", { name: "Done a" });
    await pressByKey(user, opener);
    expect(dialog()).toHaveFocus();
    confirm();
    await flush(() => {
      held.answer();
    });
    await flush(() => {
      held.reread();
    });
    expect(await screen.findByRole("status")).toHaveFocus();
  });

  it("takes focus, and scrolls nothing, from an element that holds it, as a tapped panel does", async () => {
    const held = setup({ sheet: ["a"], slow: true, holder: true });
    const holder = screen.getByTestId("holder");
    holder.focus();
    fireEvent.click(screen.getByRole("button", { name: "Done a" }));
    confirm();
    await flush(() => {
      held.answer();
    });
    // The close gave focus back to what had it, which is not the page.
    expect(holder).toHaveFocus();

    const scrolled = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockImplementation(() => undefined);
    await flush(() => {
      held.reread();
    });
    expect(await screen.findByRole("status")).toHaveFocus();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("gives nothing for a sheet that was cancelled, nor to the next plain tap", async () => {
    const held = setup({ sheet: ["a"] });
    fireEvent.click(screen.getByRole("button", { name: "Done a" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel", hidden: true }));
    expect(screen.queryByRole("dialog", { hidden: true })).toBeNull();
    expect(document.body).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    await flush(() => {
      held.answer();
    });
    const line = await screen.findByRole("status");
    expect(line).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("gives nothing once the re-read has failed: a sentence a later read draws takes no focus", async () => {
    const held = await tappedThrough({ fails: true }, "b");
    await flush(() => {
      held.reread();
    });
    // No sentence is coming from a failed read; a later one drops the row.
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Drop b" }));
    const line = await screen.findByRole("status");
    expect(line).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("gives nothing for a row left by what the member did not press, though a sheet opened", async () => {
    const held = setup({ sheet: ["a"], unpressed: true });
    fireEvent.click(screen.getByRole("button", { name: "Done a" }));
    confirm();
    await flush(() => {
      held.answer();
    });
    const line = await screen.findByRole("status");
    expect(line).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("gives nothing when the sheet that opened while the change was out was not the press's own", async () => {
    const held = setup({ slow: true });
    fireEvent.click(screen.getByRole("button", { name: "Done a" }));
    // The press's own commit is over; a sheet opened now belongs to something else.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
    fireEvent.click(screen.getByRole("button", { name: "Edit other" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel", hidden: true }));
    expect(screen.queryByRole("dialog", { hidden: true })).toBeNull();
    await flush(() => {
      held.answer();
    });
    await flush(() => {
      held.reread();
    });
    const line = await screen.findByRole("status");
    expect(line).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });

  it("leaves focus where the member put it after the sheet closed", async () => {
    const held = await tappedThrough();
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
    elsewhere.focus();
    await flush(() => {
      held.reread();
    });
    const line = await screen.findByRole("status");
    expect(line).not.toHaveFocus();
    expect(elsewhere).toHaveFocus();
  });
});

/*
 * Where a row leaves with nothing noted (a tap on an iPhone), the page is
 * given back what the row took, so the next row stays under the thumb
 * (D-300-17).
 */
describe("useLeftRow keeping the screen still", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    scrolledTo(0);
    Reflect.deleteProperty(Element.prototype, "scrollBy");
    Reflect.deleteProperty(document.documentElement, "scrollHeight");
  });

  /* The rows' boxes by the text they hold; the sentence's `li` holds "Done". */
  function boxes(sizes: {
    row: [number, number];
    line: [number, number];
    body?: [number, number];
    /* The pressed button's own box; without it, "Done" text makes the button match the sentence. */
    button?: [number, number];
    /* A sync row pinned over the page's top. */
    bar?: [number, number];
    /* A table's head; the sentence's `<p>` sits this far below its `tr`'s top. */
    head?: [number, number];
    inset?: number;
  }) {
    // jsdom lays nothing out: a page tall enough that a scroll down is never past its end.
    Object.defineProperty(document.documentElement, "scrollHeight", {
      value: 100000,
      configurable: true,
    });
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      // A scroller sits at the top of the viewport.
      const [top, bottom] = this.hasAttribute("data-sync-pinned")
        ? (sizes.bar ?? [0, 0])
        : this.tagName === "TH"
          ? (sizes.head ?? [0, 0])
          : this.getAttribute("role") === "status" && sizes.inset !== undefined
            ? [sizes.line[0] + sizes.inset, sizes.line[1]]
            : this.hasAttribute("data-sheet-body")
              ? (sizes.body ?? [0, 600])
              : this.tagName === "BUTTON" && sizes.button !== undefined
                ? sizes.button
                : this.textContent.startsWith("Done")
                  ? sizes.line
                  : sizes.row;
      return { top, bottom, height: bottom - top } as DOMRect;
    });
    return scrollBy;
  }

  /* What the browser says a sentence must clear at the top: the banner and the sync row. */
  function clearing(top: string, scrollMarginBottom?: string) {
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) =>
      element.getAttribute("role") === "status"
        ? ({ scrollMarginTop: top, scrollMarginBottom } as CSSStyleDeclaration)
        : real(element, pseudo),
    );
  }

  function scrolledTo(y: number) {
    Object.defineProperty(window, "scrollY", { value: y, configurable: true, writable: true });
  }

  it("scrolls up by the height the row lost, less the sentence's, after a tap", async () => {
    const scrollBy = boxes({ row: [-300, -100], line: [-300, -250] });
    const held = setup();
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -150, behavior: "instant" });
  });

  it("makes the same scrolls after a tap through a sheet, the sentence taking focus without one", async () => {
    const scrollBy = boxes({ row: [-300, -100], line: [-300, -250] });
    const held = setup({ sheet: ["b"], slow: true });
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm", hidden: true }));
    await flush(() => {
      held.answer();
    });
    // After the sheet's own give-back: what is counted is the sentence's.
    const scrolled = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockImplementation(() => undefined);
    await flush(() => {
      held.reread();
    });
    const line = await screen.findByRole("status");
    expect(line).toHaveFocus();
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -150, behavior: "instant" });
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "nearest", behavior: "instant" });
    expect(scrolled.mock.contexts).toEqual([line]);
  });

  async function tapped(
    geometry: {
      row: [number, number];
      button: [number, number];
      line: [number, number];
      body?: [number, number];
      bar?: [number, number];
      head?: [number, number];
      inset?: number;
    },
    {
      clientY = 330,
      detail = 1,
      props = {},
      between,
      bottom,
      focused = false,
      clearance = "56px",
    }: {
      clientY?: number;
      detail?: number;
      props?: Parameters<typeof setup>[0];
      between?: () => void;
      /* The sentence's `scroll-margin-bottom`: the nav and what sits over the bottom. */
      bottom?: string;
      /* The button had focus at the click, as a Chromium tap leaves it (#339). */
      focused?: boolean;
      /* The sentence's `scroll-margin-top`: the banner and the sync row's room. */
      clearance?: string;
    } = {},
  ) {
    clearing(clearance, bottom);
    const scrollBy = boxes(geometry);
    const held = setup(props);
    scrolledTo(1000);
    const done = screen.getByRole("button", { name: "Done b" });
    if (focused) done.focus();
    fireEvent.click(done, { detail, clientY });
    if (focused) await focusDropped();
    between?.();
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    return scrollBy;
  }

  describe("a tap on a row that began above the view puts the sentence under the thumb (#332)", () => {
    /* The issue's geometry at 32px: the page at 1000, a row 788 tall above the view, its button
       98 tall, tapped 49 down. */
    const worked = {
      row: [-168, 620] as [number, number],
      button: [281, 379] as [number, number],
      line: [-168, -86] as [number, number],
    };

    it("puts the sentence's middle on the old tap point, not its foot at the row's", async () => {
      const scrollBy = await tapped(worked);
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -457, behavior: "instant" });
    });

    it("does the same at 16px, where the sentence is shorter than the row's controls", async () => {
      const scrollBy = await tapped(
        { row: [-50, 160], button: [100, 144], line: [-50, -8] },
        { clientY: 122 },
      );
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -151, behavior: "instant" });
    });

    it("keeps the foot where the tap was already in the sentence's lower half", async () => {
      const scrollBy = await tapped(
        { row: [-50, 160], button: [100, 144], line: [-50, -8] },
        { clientY: 143 },
      );
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -168, behavior: "instant" });
    });

    it("keeps the sentence's top at the view's top plus the banner when the tap was near it", async () => {
      const scrollBy = await tapped(
        { row: [-300, 600], button: [60, 104], line: [-300, -218] },
        { clientY: 70 },
      );
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -356, behavior: "instant" });
    });

    it("lets the sentence rise to a tap in the top band the clearance sets aside", async () => {
      // The tap at 20 is above the 56px clearance, but it reached a button: nothing covered it.
      const scrollBy = await tapped(
        { row: [-400, 300], button: [-30, 68], line: [-400, -318] },
        { clientY: 20 },
      );
      // The sentence's top lands at 8, 12px above the tap.
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -408, behavior: "instant" });
    });

    it("leaves 12px of sentence above a tap at the clearance", async () => {
      // A tap at 56 is exactly the old floor: the top would sit on it. It lands at 44.
      const scrollBy = await tapped(
        { row: [-400, 300], button: [-30, 104], line: [-400, -318] },
        { clientY: 56 },
      );
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -444, behavior: "instant" });
    });

    it("asks for nothing at the page foot, whatever a tap's middle shift", async () => {
      // The sentence's middle is below the tap, so the shift is +55 against a page with no room.
      const scrollBy = await tapped(
        { row: [-100, 700], button: [300, 344], line: [250, 500] },
        {
          clientY: 320,
          between: () => {
            Object.defineProperty(document.documentElement, "scrollHeight", {
              value: window.innerHeight + 1000,
              configurable: true,
            });
          },
        },
      );
      expect(scrollBy).not.toHaveBeenCalled();
    });

    it("keeps the sentence's foot above the nav when the row's own foot was under it (#340)", async () => {
      // The row ends at 700, 100px under the nav's top at 668: the foot rule would leave the
      // sentence's foot there; the ceiling stops it at 668.
      const scrollBy = await tapped(
        { row: [-168, 700], button: [620, 664], line: [-168, -86] },
        { clientY: 650, bottom: "100px" },
      );
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -754, behavior: "instant" });
    });

    it("keeps the foot rule for a key press, whose click has no pointer", async () => {
      const scrollBy = await tapped(worked, { detail: 0 });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -706, behavior: "instant" });
    });

    it("keeps the foot rule when the member scrolled during the wait", async () => {
      for (const scroll of [fireEvent.wheel, fireEvent.touchMove]) {
        cleanup();
        vi.restoreAllMocks();
        const scrollBy = await tapped(worked, {
          between: () => {
            scroll(document.body);
          },
        });
        expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -706, behavior: "instant" });
      }
    });

    it("keeps the foot rule when the member went to a field outside any dialog", async () => {
      const notes = document.createElement("textarea");
      document.body.append(notes);
      onTestFinished(() => {
        notes.remove();
      });
      const scrollBy = await tapped(worked, {
        between: () => {
          notes.focus();
        },
      });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -706, behavior: "instant" });
    });

    it("still puts it under the tap when the field is inside a dialog", async () => {
      const dialog = document.createElement("div");
      dialog.setAttribute("role", "dialog");
      const notes = document.createElement("textarea");
      dialog.append(notes);
      document.body.append(dialog);
      onTestFinished(() => {
        dialog.remove();
      });
      const scrollBy = await tapped(worked, {
        between: () => {
          notes.focus();
        },
      });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -457, behavior: "instant" });
    });

    it("keeps the foot rule when a press elsewhere follows the one in the row", async () => {
      const scrollBy = await tapped(worked, {
        between: () => {
          fireEvent.click(screen.getByRole("button", { name: "Outside" }), {
            detail: 1,
            clientY: 10,
          });
        },
      });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -706, behavior: "instant" });
    });

    it("keeps the tap through the clear a press site makes right after the press", async () => {
      const scrollBy = await tapped(worked, { props: { clearsAfterPress: true } });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -457, behavior: "instant" });
    });

    it("measures the middle in the view the member left, as the lowered page's drift", async () => {
      clearing("56px");
      const scrollBy = boxes({ row: [-300, 600], button: [60, 104], line: [-300, -218] });
      const held = setup({ slow: true });
      scrolledTo(1000);
      fireEvent.click(screen.getByRole("button", { name: "Done b" }), { detail: 1, clientY: 70 });
      await act(async () => {
        held.answer();
        await Promise.resolve();
      });
      scrolledTo(900);
      act(() => {
        held.reread();
      });
      await screen.findByRole("status");
      // Against the view at 1000, the sentence is the same -356 as undrifted.
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -356, behavior: "instant" });
    });

    it("works in a panel's body by its own scroll, with its top as the floor and no banner", async () => {
      clearing("56px");
      boxes({
        row: [20, 500],
        button: [90, 134],
        line: [20, 70],
        body: [80, 680],
      });
      const body = vi.fn();
      Element.prototype.scrollBy = body;
      const held = setup({ inSheet: true });
      const sheetBody = document.querySelector<HTMLElement>("[data-sheet-body]");
      if (sheetBody === null) throw new Error("no panel body");
      sheetBody.scrollTop = 120;
      fireEvent.click(screen.getByRole("button", { name: "Done b" }), { detail: 1, clientY: 100 });
      act(() => {
        held.answer();
      });
      await screen.findByRole("status");
      expect(body).toHaveBeenCalledExactlyOnceWith({ top: -60, behavior: "instant" });
    });

    it("stops listening for clicks when the list unmounts", () => {
      const removed = vi.spyOn(document, "removeEventListener");
      const { unmount } = render(
        <List held={{ answer: () => undefined, reread: () => undefined }} />,
      );
      unmount();
      expect(removed).toHaveBeenCalledWith("click", expect.any(Function), { capture: true });
    });
  });

  describe("a tap on a row that began in view puts the sentence under the thumb unless its top already holds it (#340)", () => {
    const issue = {
      row: [184, 360] as [number, number],
      button: [308, 352] as [number, number],
      line: [184, 250] as [number, number],
    };

    it("puts the sentence's middle on the tap when the row is taller than the sentence", async () => {
      const scrollBy = await tapped(issue);
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -113, behavior: "instant" });
    });

    it("moves nothing when the sentence's top already holds the tap", async () => {
      const scrollBy = await tapped(
        { row: [184, 360], button: [190, 234], line: [184, 250] },
        { clientY: 220 },
      );
      expect(scrollBy).not.toHaveBeenCalled();
    });

    it("still absorbs a line that shrank above it in the same commit when the tap is held", async () => {
      const scrollBy = await tapped(
        { row: [184, 360], button: [190, 234], line: [144, 210] },
        { clientY: 220 },
      );
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -40, behavior: "instant" });
    });

    it("puts the middle on the tap whatever arrived above the sentence", async () => {
      const scrollBy = await tapped({ ...issue, line: [224, 290] });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -73, behavior: "instant" });
    });

    it("keeps the sentence's foot above the nav", async () => {
      const scrollBy = await tapped(
        { row: [184, 660], button: [610, 660], line: [184, 250] },
        { clientY: 655, bottom: "100px" },
      );
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -418, behavior: "instant" });
    });

    it("lets the sentence rise to a tap at the row's top, no higher than 12px above it", async () => {
      const seen: string[] = [];
      vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
        seen.push(this instanceof HTMLElement ? this.style.scrollMarginTop : "");
      });
      const scrollBy = await tapped(
        { row: [60, 236], button: [60, 104], line: [60, 126] },
        { clientY: 64 },
      );
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 8, behavior: "instant" });
      // The floor is 64 - 12 = 52 in a view at 0, below the 56px clearance.
      expect(seen).toEqual(["52px"]);
    });

    it("keeps the top at the row's for a key press", async () => {
      const scrollBy = await tapped(issue, { detail: 0 });
      expect(scrollBy).not.toHaveBeenCalled();
    });

    it("keeps the top at the row's when the member scrolled during the wait", async () => {
      const scrollBy = await tapped(issue, {
        between: () => {
          fireEvent.wheel(document.body);
        },
      });
      expect(scrollBy).not.toHaveBeenCalled();
    });

    it("keeps the top at the row's when the member went to a field outside any dialog", async () => {
      const notes = document.createElement("textarea");
      document.body.append(notes);
      onTestFinished(() => {
        notes.remove();
      });
      const scrollBy = await tapped(issue, {
        between: () => {
          notes.focus();
        },
      });
      expect(scrollBy).not.toHaveBeenCalled();
    });

    it("moves nothing for a row that began below the view", async () => {
      const scrollBy = await tapped(
        { row: [800, 1000], button: [900, 944], line: [750, 800] },
        { clientY: 920 },
      );
      expect(scrollBy).not.toHaveBeenCalled();
    });

    it("measures the middle in the view the member left, as the lowered page's drift", async () => {
      clearing("56px");
      const scrollBy = boxes(issue);
      const held = setup({ slow: true });
      scrolledTo(1000);
      fireEvent.click(screen.getByRole("button", { name: "Done b" }), { detail: 1, clientY: 330 });
      await act(async () => {
        held.answer();
        await Promise.resolve();
      });
      scrolledTo(900);
      act(() => {
        held.reread();
      });
      await screen.findByRole("status");
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -113, behavior: "instant" });
    });

    it("keeps the sentence's foot in a panel's body, by its own scroll", async () => {
      clearing("56px");
      boxes({ row: [200, 690], button: [630, 680], line: [200, 250], body: [80, 680] });
      const body = vi.fn();
      Element.prototype.scrollBy = body;
      const held = setup({ inSheet: true });
      const sheetBody = document.querySelector<HTMLElement>("[data-sheet-body]");
      if (sheetBody === null) throw new Error("no panel body");
      // jsdom's clientHeight is 0, which reads the row as below the view.
      Object.defineProperty(sheetBody, "clientHeight", { value: 600, configurable: true });
      sheetBody.scrollTop = 120;
      fireEvent.click(screen.getByRole("button", { name: "Done b" }), { detail: 1, clientY: 670 });
      act(() => {
        held.answer();
      });
      await screen.findByRole("status");
      expect(body).toHaveBeenCalledExactlyOnceWith({ top: -430, behavior: "instant" });
    });
  });

  describe("a tap in the top band keeps the sentence's floor for the nearest scroll (#348)", () => {
    const band = {
      row: [-400, 300] as [number, number],
      button: [-30, 68] as [number, number],
      line: [-400, -318] as [number, number],
    };
    const wide = { ...band, button: [-30, 104] as [number, number] };

    /* What the sentence's own scroll margin is when each nearest scroll runs, and its argument. */
    function nearest() {
      const seen: { margin: string; arg: unknown }[] = [];
      vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (
        this: Element,
        arg?: boolean | ScrollIntoViewOptions,
      ) {
        seen.push({ margin: this instanceof HTMLElement ? this.style.scrollMarginTop : "", arg });
      });
      return seen;
    }

    function margin(): string {
      return screen.getByRole("status").style.scrollMarginTop;
    }

    function pinBar() {
      const bar = document.createElement("button");
      bar.setAttribute("data-sync-pinned", "");
      document.body.append(bar);
      onTestFinished(() => {
        bar.remove();
      });
    }

    afterEach(() => {
      document.documentElement.style.removeProperty("--banner-top");
    });

    it("lands the nearest scroll on the floor, not the clearance, as an iPhone tap does", async () => {
      const seen = nearest();
      const scrollBy = await tapped(band, { clientY: 20 });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -408, behavior: "instant" });
      expect(seen).toEqual([{ margin: "8px", arg: { block: "nearest", behavior: "instant" } }]);
    });

    it("does the same after a Chromium tap, whose focus scrolls the nearest", async () => {
      const seen = nearest();
      await tapped(band, { clientY: 20, focused: true });
      expect(seen).toEqual([{ margin: "8px", arg: { block: "nearest" } }]);
      expect(screen.getByRole("status")).toHaveFocus();
    });

    it("keeps the floor on the sentence for a sheet's return focus", async () => {
      await tapped(band, { clientY: 20 });
      expect(margin()).toBe("8px");
    });

    it("writes nothing for a tap at the clearance, where the floor is the clearance", async () => {
      const seen = nearest();
      const scrollBy = await tapped(wide, { clientY: 68 });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -456, behavior: "instant" });
      expect(seen.map((one) => one.margin)).toEqual([""]);
    });

    it("rounds the floor down, so a fractional landing is never above the margin", async () => {
      const seen = nearest();
      const scrollBy = await tapped(wide, { clientY: 67.5 });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -455.5, behavior: "instant" });
      expect(seen.map((one) => one.margin)).toEqual(["55px"]);
    });

    it("keeps the floor where the foot rule leaves the top above it", async () => {
      const seen = nearest();
      const scrollBy = await tapped(
        { row: [-400, 100], button: [0, 60], line: [-400, -222] },
        { clientY: 27 },
      );
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -322, behavior: "instant" });
      expect(seen.map((one) => one.margin)).toEqual(["15px"]);
    });

    it("measures the floor to the sentence's own top, a `tr`'s padding below the row's", async () => {
      const seen = nearest();
      const scrollBy = await tapped(
        { row: [-400, 100], button: [0, 60], line: [-400, -222], inset: 12 },
        { clientY: 27, props: { table: true } },
      );
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -322, behavior: "instant" });
      expect(seen.map((one) => one.margin)).toEqual(["27px"]);
    });

    it("keeps the top under a table's head that is stuck over the page", async () => {
      const seen = nearest();
      const scrollBy = await tapped(
        { ...band, head: [0, 50] },
        { clientY: 30, props: { table: true } },
      );
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -450, behavior: "instant" });
      expect(seen.map((one) => one.margin)).toEqual(["50px"]);
    });

    it("is on the sentence when a modal closing in the arrival's commit scrolls it into view", async () => {
      const seen = nearest();
      await tapped(band, { clientY: 20, props: { modal: true } });
      // The modal's return focus is the one scroll, and it already sees the band.
      expect(seen).toEqual([{ margin: "8px", arg: { block: "nearest" } }]);
    });

    it("keeps the top under a pinned sync row", async () => {
      pinBar();
      const seen = nearest();
      const scrollBy = await tapped({ ...band, bar: [0, 44] }, { clientY: 50 });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -444, behavior: "instant" });
      expect(seen.map((one) => one.margin)).toEqual(["44px"]);
    });

    it("counts a row that pinned during the wait", async () => {
      const seen = nearest();
      const scrollBy = await tapped({ ...band, bar: [0, 44] }, { clientY: 30, between: pinBar });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -444, behavior: "instant" });
      expect(seen.map((one) => one.margin)).toEqual(["44px"]);
    });

    it("stops at the clearance for a sync row that wrapped taller than it", async () => {
      pinBar();
      const seen = nearest();
      const scrollBy = await tapped({ ...band, button: [-30, 104], bar: [0, 70] }, { clientY: 75 });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -456, behavior: "instant" });
      expect(seen.map((one) => one.margin)).toEqual([""]);
    });

    it("keeps the top under the update banner", async () => {
      document.documentElement.style.setProperty("--banner-top", "40px");
      const seen = nearest();
      const scrollBy = await tapped(band, { clientY: 45, clearance: "96px" });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -440, behavior: "instant" });
      expect(seen.map((one) => one.margin)).toEqual(["40px"]);
    });

    it("never puts the top above the view's top", async () => {
      const seen = nearest();
      const scrollBy = await tapped(band, { clientY: 7 });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -400, behavior: "instant" });
      expect(seen.map((one) => one.margin)).toEqual(["0px"]);
    });

    it("leaves a key press to D-300-18's nearest scroll, with no margin", async () => {
      const seen = nearest();
      await tapped(band, { clientY: 20, detail: 0, focused: true });
      expect(seen).toEqual([{ margin: "", arg: { block: "nearest" } }]);
    });

    it("writes no margin and scrolls no nearest when the member scrolled during the wait", async () => {
      const seen = nearest();
      await tapped(band, {
        clientY: 20,
        focused: true,
        between: () => {
          fireEvent.wheel(document.body);
        },
      });
      expect(seen).toEqual([]);
      expect(margin()).toBe("");
    });

    it("leaves a panel's body as it was, with no pinned bound and no margin", async () => {
      clearing("56px");
      const seen = nearest();
      boxes({ row: [20, 500], button: [90, 134], line: [20, 70], body: [80, 680] });
      const body = vi.fn();
      Element.prototype.scrollBy = body;
      const held = setup({ inSheet: true });
      const sheetBody = document.querySelector<HTMLElement>("[data-sheet-body]");
      if (sheetBody === null) throw new Error("no panel body");
      sheetBody.scrollTop = 120;
      fireEvent.click(screen.getByRole("button", { name: "Done b" }), { detail: 1, clientY: 85 });
      act(() => {
        held.answer();
      });
      await screen.findByRole("status");
      expect(body).toHaveBeenCalledExactlyOnceWith({ top: -53, behavior: "instant" });
      expect(seen.map((one) => one.margin)).toEqual([""]);
      expect(margin()).toBe("");
    });

    it("writes the floor on what the focus scroll takes in, and clears it on the next arrival", async () => {
      clearing("56px");
      boxes(band);
      const held = setup({ together: true });
      scrolledTo(1000);
      fireEvent.click(screen.getByRole("button", { name: "Done b" }), { detail: 1, clientY: 20 });
      act(() => {
        held.answer();
      });
      await screen.findByRole("status");
      const wrapper = screen.getByRole("status").closest<HTMLElement>("[data-scroll-together]");
      if (wrapper === null) throw new Error("no wrapper");
      expect(wrapper.style.scrollMarginTop).toBe("8px");
      expect(margin()).toBe("");

      fireEvent.click(screen.getByRole("button", { name: "Done a" }), { detail: 0 });
      act(() => {
        held.answer();
      });
      await waitFor(() => {
        expect(wrapper.style.scrollMarginTop).toBe("");
      });
    });
  });

  describe("a tap that focused its button, as Chromium's does, is kept still too (#339)", () => {
    const worked = {
      row: [-168, 620] as [number, number],
      button: [281, 379] as [number, number],
      line: [-168, -86] as [number, number],
    };
    const issue = {
      row: [184, 360] as [number, number],
      button: [308, 352] as [number, number],
      line: [184, 250] as [number, number],
    };

    it.each([
      ["began above the view", worked, {}, -457],
      ["began in view", issue, {}, -113],
      [
        "began in view, its top holding the tap",
        // The sentence is drawn 16 below the row's top, as a line arriving above it does.
        {
          ...issue,
          button: [190, 234] as [number, number],
          line: [200, 266] as [number, number],
        },
        { clientY: 220 },
        16,
      ],
      [
        "began below the view",
        {
          row: [800, 1000] as [number, number],
          button: [900, 944] as [number, number],
          line: [750, 800] as [number, number],
        },
        { clientY: 920 },
        null,
      ],
    ])(
      "scrolls as an unfocused tap does, and the sentence has focus: a row that %s",
      async (_what, geometry, options, top) => {
        const scrollBy = await tapped(geometry, { ...options, focused: true });
        if (top === null) expect(scrollBy).not.toHaveBeenCalled();
        else expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top, behavior: "instant" });
        expect(screen.getByRole("status")).toHaveFocus();
      },
    );

    it("scrolls once, then focus's nearest scroll runs once", async () => {
      const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
      const scrollBy = await tapped(worked, { focused: true });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -457, behavior: "instant" });
      expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
    });

    it("keeps the foot rule, with no pull to the sentence, when the member scrolled during the wait", async () => {
      const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
      const scrollBy = await tapped(worked, {
        focused: true,
        between: () => {
          fireEvent.wheel(document.body);
        },
      });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -706, behavior: "instant" });
      expect(scrollIntoView).not.toHaveBeenCalled();
      expect(screen.getByRole("status")).toHaveFocus();
    });

    it("leaves a tap on a control outside the row to the browser, as a key press is", async () => {
      const scrollBy = await tapped(worked, {
        focused: true,
        between: () => {
          const outside = screen.getByRole("button", { name: "Outside" });
          outside.focus();
          fireEvent.click(outside, { detail: 1, clientY: 10 });
        },
      });
      expect(scrollBy).not.toHaveBeenCalled();
    });
  });

  it("scrolls nothing for a list that was read again: the row's old place means nothing in the new rows", async () => {
    const scrollBy = boxes({ row: [-300, -100], line: [-300, -250] });
    const held = setup({ replaced: true });
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    expect(scrollBy).not.toHaveBeenCalled();
    expect(document.documentElement.style.getPropertyValue("overflow-anchor")).toBe("");
  });

  it("scrolls nothing after a key press that noted a button, whose focus scrolls the sentence", async () => {
    const scrollBy = boxes({ row: [-300, -100], line: [-300, -250] });
    const user = userEvent.setup();
    const held = setup();
    await pressByKey(user, screen.getByRole("button", { name: "Done b" }));
    await focusDropped();
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("scrolls nothing when the row began on the screen: the sentence is in view where it was", async () => {
    const scrollBy = boxes({ row: [100, 300], line: [100, 150] });
    const held = setup();
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("keeps the sentence's top at the row's when the row began in view and something above it changed in the same commit", async () => {
    // A line above shrank by 40px as the row left: the sentence drew 40px higher than the row stood.
    const scrollBy = boxes({ row: [100, 300], line: [60, 110] });
    const held = setup();
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -40, behavior: "instant" });
  });

  it("keeps the sentence's top at the row's when what is above grew too", async () => {
    const scrollBy = boxes({ row: [100, 300], line: [150, 200] });
    const held = setup();
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 50, behavior: "instant" });
  });

  it("scrolls nothing for a row that began below the view, whatever went above it", async () => {
    const scrollBy = boxes({ row: [900, 1100], line: [850, 900] });
    const held = setup();
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("scrolls nothing when the browser already held the page, as Chromium's anchoring does", async () => {
    const scrollBy = boxes({ row: [-300, -100], line: [-300, -100] });
    const held = setup();
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("still scrolls when a press outside any row follows the one in the row", async () => {
    const scrollBy = boxes({ row: [-300, -100], line: [-300, -250] });
    const held = setup();
    fireEvent.keyDown(screen.getByRole("button", { name: "Outside" }));
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    // A press in a sheet, outside the list, does not forget which row it was.
    fireEvent.click(screen.getByRole("button", { name: "Outside" }));
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });

  it("scrolls nothing for a row that was gone by the time it left", async () => {
    const scrollBy = boxes({ row: [-300, -100], line: [-300, -250] });
    const held = setup();
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    // Drawn gone before the answer: another admin's change, read by a poll.
    fireEvent.click(screen.getByRole("button", { name: "Drop b" }));
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("holds the page by where the row sat in the document, not the viewport, as the member scrolls", async () => {
    const scrollBy = boxes({ row: [-300, -100], line: [-300, -250] });
    const held = setup({ slow: true });
    scrolledTo(0);
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    await act(async () => {
      held.answer();
      await Promise.resolve();
    });
    // Scrolled down 50 while the re-read was out: every box is 50 higher.
    scrolledTo(50);
    fireEvent.wheel(document.body);
    boxes({ row: [-350, -150], line: [-350, -300] });
    act(() => {
      held.reread();
    });
    await screen.findByRole("status");
    // The viewport boxes differ by -200; the document's by -150.
    expect(scrollBy).toHaveBeenLastCalledWith({ top: -150, behavior: "instant" });
  });

  it("gives what the member read on to its place, and no pull to the sentence, when they scrolled on past the row", async () => {
    const scrollBy = boxes({ row: [-300, -100], line: [-300, -250] });
    const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
    const held = setup({ slow: true });
    scrolledTo(500);
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    await act(async () => {
      held.answer();
      await Promise.resolve();
    });
    // Read on 400 while the re-read was out; the row is still above the view.
    scrolledTo(900);
    fireEvent.wheel(document.body);
    // The sentence sits where the row began (200 in the document), 50 tall.
    boxes({ row: [-700, -500], line: [-700, -650] });
    act(() => {
      held.reread();
    });
    await screen.findByRole("status");
    // The sentence's foot (-650 + 900) at the row's old foot (-100 + 500).
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -150, behavior: "instant" });
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("scrolls nothing when the member scrolled up past the row, which is now below the view", async () => {
    const scrollBy = boxes({ row: [-300, -100], line: [-300, -250] });
    const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
    const held = setup({ slow: true });
    scrolledTo(500);
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    await act(async () => {
      held.answer();
      await Promise.resolve();
    });
    // The row sat at 200 in the document; the view is now 0 to 800 or so.
    scrolledTo(0);
    fireEvent.touchMove(document.body);
    boxes({ row: [200, 400], line: [200, 250] });
    act(() => {
      held.reread();
    });
    await screen.findByRole("status");
    expect(scrollBy).not.toHaveBeenCalled();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("gives a panel's reader the scroll back, but no pull to the sentence, when its body moved during the re-read", async () => {
    boxes({ row: [-300, -100], line: [-300, -250] });
    const body = vi.fn();
    Element.prototype.scrollBy = body;
    const held = setup({ slow: true, inSheet: true });
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    await act(async () => {
      held.answer();
      await Promise.resolve();
    });
    const sheetBody = document.querySelector<HTMLElement>("[data-sheet-body]");
    if (sheetBody === null) throw new Error("no panel body");
    sheetBody.scrollTop = 120;
    fireEvent.wheel(sheetBody);
    act(() => {
      held.reread();
    });
    await screen.findByRole("status");
    expect(body).toHaveBeenCalledExactlyOnceWith({ top: -30, behavior: "instant" });
  });

  it("still scrolls the sentence into view for a tap when nothing moved, after giving the scroll back", async () => {
    boxes({ row: [-300, -100], line: [-300, -250] });
    const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
    const held = setup();
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  describe("what the member scrolled, and what the browser moved (#300)", () => {
    afterEach(() => {
      scrolledTo(0);
    });

    it("still scrolls the sentence into view after a tap when the browser alone moved the page", async () => {
      boxes({ row: [-300, -100], line: [-300, -250] });
      const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
      const held = setup({ slow: true });
      fireEvent.click(screen.getByRole("button", { name: "Done b" }));
      await act(async () => {
        held.answer();
        await Promise.resolve();
      });
      // WebKit moves the page as the row is removed: no wheel, touch or key.
      scrolledTo(600);
      act(() => {
        held.reread();
      });
      await screen.findByRole("status");
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
    });

    it("still scrolls the sentence into view after a key press when the browser alone moved the page", async () => {
      boxes({ row: [-300, -100], line: [-300, -250] });
      const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
      const user = userEvent.setup();
      const held = setup({ slow: true });
      await pressByKey(user, screen.getByRole("button", { name: "Done b" }));
      await act(async () => {
        held.answer();
        await Promise.resolve();
      });
      scrolledTo(600);
      act(() => {
        held.reread();
      });
      await screen.findByRole("status");
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
    });

    it("scrolls nothing into view after a key press when the member scrolled", async () => {
      boxes({ row: [-300, -100], line: [-300, -250] });
      const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
      const user = userEvent.setup();
      const held = setup({ slow: true });
      await pressByKey(user, screen.getByRole("button", { name: "Done b" }));
      await act(async () => {
        held.answer();
        await Promise.resolve();
      });
      fireEvent.keyDown(document.body, { key: "PageDown" });
      act(() => {
        held.reread();
      });
      await screen.findByRole("status");
      expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it("stops listening for the member on a refusal whose row stayed", async () => {
      boxes({ row: [-300, -100], line: [-300, -250] });
      const remove = vi.spyOn(document, "removeEventListener");
      const held = setup({ slow: true, refuses: true });
      fireEvent.click(screen.getByRole("button", { name: "Done b" }));
      await act(async () => {
        held.answer();
        await Promise.resolve();
      });
      expect(remove.mock.calls.filter(([type]) => type === "wheel")).toHaveLength(0);
      await act(async () => {
        held.reread();
        await Promise.resolve();
      });
      expect(remove.mock.calls.filter(([type]) => type === "wheel")).toHaveLength(1);
      remove.mockRestore();
    });

    it("keeps listening after a failed re-read, until the sentence a later read draws", async () => {
      boxes({ row: [-300, -100], line: [-300, -250] });
      const remove = vi.spyOn(document, "removeEventListener");
      const held = setup({ slow: true, fails: true });
      fireEvent.click(screen.getByRole("button", { name: "Done b" }));
      await act(async () => {
        held.answer();
        await Promise.resolve();
      });
      await act(async () => {
        held.reread();
        await Promise.resolve();
      });
      expect(remove.mock.calls.filter(([type]) => type === "wheel")).toHaveLength(0);
      fireEvent.click(screen.getByRole("button", { name: "Drop b" }));
      await screen.findByRole("status");
      expect(remove.mock.calls.filter(([type]) => type === "wheel")).toHaveLength(1);
      remove.mockRestore();
    });

    it.each([
      ["a tap, the press given back", false, true],
      ["a tap, the press kept", false, false],
      ["a key, the press given back", true, true],
    ])(
      "draws the sentence a later read brings with no scroll once a failed re-read spent the press: %s",
      async (_name, byKey, givesBack) => {
        boxes({ row: [-300, -100], line: [-300, -250] });
        const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
        const user = userEvent.setup();
        const held = setup({ slow: true, fails: true, givesBack });
        const done = screen.getByRole("button", { name: "Done b" });
        if (byKey) await pressByKey(user, done);
        else fireEvent.click(done);
        await act(async () => {
          held.answer();
          await Promise.resolve();
        });
        await act(async () => {
          held.reread();
          await Promise.resolve();
        });
        fireEvent.click(screen.getByRole("button", { name: "Drop b" }));
        await screen.findByRole("status");
        expect(scrollIntoView).not.toHaveBeenCalled();
      },
    );

    it.each([
      ["a keyed press", false],
      ["a tap that focused its button", true],
    ])(
      "still scrolls to a sentence a later read brings when %s kept its button",
      async (_what, tap) => {
        boxes({ row: [-300, -100], line: [-300, -250] });
        const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
        const user = userEvent.setup();
        const held = setup({ slow: true, fails: true });
        const done = screen.getByRole("button", { name: "Done b" });
        if (tap) {
          done.focus();
          fireEvent.click(done, { detail: 1, clientY: 330 });
        } else await pressByKey(user, done);
        await act(async () => {
          held.answer();
          await Promise.resolve();
        });
        await act(async () => {
          held.reread();
          await Promise.resolve();
        });
        fireEvent.click(screen.getByRole("button", { name: "Drop b" }));
        await screen.findByRole("status");
        expect(scrollIntoView).toHaveBeenCalled();
      },
    );

    it.each([
      ["a keyed press", false],
      ["a tap that focused its button", true],
    ])(
      "scrolls nothing for a sentence a later read draws when the member scrolled after a failed re-read, %s that kept its button",
      async (_what, tap) => {
        boxes({ row: [-300, -100], line: [-300, -250] });
        const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
        const user = userEvent.setup();
        const held = setup({ slow: true, fails: true });
        const done = screen.getByRole("button", { name: "Done b" });
        if (tap) {
          done.focus();
          fireEvent.click(done, { detail: 1, clientY: 330 });
        } else await pressByKey(user, done);
        await act(async () => {
          held.answer();
          await Promise.resolve();
        });
        await act(async () => {
          held.reread();
          await Promise.resolve();
        });
        fireEvent.wheel(document.body);
        fireEvent.click(screen.getByRole("button", { name: "Drop b" }));
        const line = await screen.findByRole("status");
        expect(line).toHaveFocus();
        expect(scrollIntoView).not.toHaveBeenCalled();
      },
    );

    it("keeps listening through the clear a press site makes right after the press", async () => {
      boxes({ row: [-300, -100], line: [-300, -250] });
      const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
      const held = setup({ slow: true, clearsAfterPress: true });
      fireEvent.click(screen.getByRole("button", { name: "Done b" }));
      await act(async () => {
        held.answer();
        await Promise.resolve();
      });
      fireEvent.touchMove(document.body);
      act(() => {
        held.reread();
      });
      await screen.findByRole("status");
      expect(scrollIntoView).not.toHaveBeenCalled();
    });
  });

  describe("a scroll the browser lowered during the wait (#330)", () => {
    /*
     * A tap leaves with the page at `from` and the row at `row`; the page is then
     * lowered to `to` with no wheel, touch or key (a clamp, or a scroll up nobody saw (C3)),
     * and the sentence is drawn at `line`. `input` is what the member did in between.
     */
    async function lowered(
      from: number,
      to: number,
      sizes: { row: [number, number]; line: [number, number] },
      input?: "wheel" | "touch",
      /* What has focus as the row leaves, and loses it before the wait is over. */
      typing?: "textarea" | "dialog" | "typedAfterPress" | "typedBeforePress",
    ) {
      const scrollBy = boxes({ row: sizes.row, line: sizes.row });
      const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
      const held = setup({ slow: true });
      scrolledTo(from);
      const focused = document.createElement(typing === "dialog" ? "div" : "textarea");
      const typesLater = typing === "typedAfterPress" || typing === "typedBeforePress";
      if (typing !== undefined) {
        focused.tabIndex = -1;
        document.body.append(focused);
        onTestFinished(() => {
          focused.remove();
        });
        if (typing === "typedBeforePress") {
          focused.focus();
          focused.blur();
        } else if (!typesLater) focused.focus();
      }
      fireEvent.click(screen.getByRole("button", { name: "Done b" }));
      // The tap's pointerdown moves focus from the field to the sheet's own container.
      const container = document.createElement("div");
      if (typing === "typedAfterPress") {
        container.tabIndex = -1;
        document.body.append(container);
        onTestFinished(() => {
          container.remove();
        });
        focused.focus();
        container.focus();
      }
      await act(async () => {
        held.answer();
        await Promise.resolve();
      });
      focused.blur();
      scrolledTo(to);
      if (input === "wheel") fireEvent.wheel(document.body);
      if (input === "touch") fireEvent.touchMove(document.body);
      boxes({ row: sizes.line, line: sizes.line });
      act(() => {
        held.reread();
      });
      await screen.findByRole("status");
      return { scrollBy, scrollIntoView };
    }

    it("puts the sentence's top at the row's top in the view the member left", async () => {
      const { scrollBy } = await lowered(1000, 900, { row: [100, 300], line: [200, 250] });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 100, behavior: "instant" });
    });

    it("undoes the clamp a session's households met at the page foot", async () => {
      const { scrollBy } = await lowered(1274, 1145, { row: [184, 360], line: [-161, -95] });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -345, behavior: "instant" });
    });

    it("puts the sentence's foot at the row's foot when the row began above the view", async () => {
      const { scrollBy } = await lowered(1000, 900, { row: [-300, -100], line: [-200, -150] });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -50, behavior: "instant" });
    });

    it("decides the branch against the view the member left, not the lowered one", async () => {
      // Just above the view at 1000; at the lowered 900 it would read as in view, and give +100.
      const { scrollBy } = await lowered(1000, 900, { row: [-20, 180], line: [80, 130] });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -50, behavior: "instant" });
    });

    it("scrolls nothing for a row that began below the view", async () => {
      const { scrollBy } = await lowered(1000, 900, { row: [900, 1100], line: [900, 950] });
      expect(scrollBy).not.toHaveBeenCalled();
    });

    it("reads a row near the view's foot as in view, though the lowered page would put it below", async () => {
      // 700 down at 1000 is in a 768 view; at the lowered 900 it would read as 800, below.
      const { scrollBy } = await lowered(1000, 900, { row: [700, 900], line: [800, 850] });
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 100, behavior: "instant" });
    });

    it.each([
      ["a wheel", "wheel"],
      ["a touch", "touch"],
    ] as const)(
      "keeps the page as it is, in content terms, when %s scrolled it as it got shorter",
      async (_name, input) => {
        const { scrollBy, scrollIntoView } = await lowered(
          1000,
          900,
          { row: [100, 300], line: [200, 250] },
          input,
        );
        expect(scrollBy).not.toHaveBeenCalled();
        expect(scrollIntoView).not.toHaveBeenCalled();
      },
    );

    it("keeps a raise no member made, as it did before", async () => {
      const { scrollBy } = await lowered(1000, 1100, { row: [100, 300], line: [0, 50] });
      expect(scrollBy).not.toHaveBeenCalled();
    });

    /* The body sits 80 down the screen, so a content position is not a screen one. */
    async function panelLowered(typing = false) {
      boxes({ row: [-300, -100], line: [-300, -100], body: [80, 680] });
      const body = vi.fn();
      Element.prototype.scrollBy = body;
      const held = setup({ slow: true, inSheet: true });
      const sheetBody = document.querySelector<HTMLElement>("[data-sheet-body]");
      if (sheetBody === null) throw new Error("no panel body");
      sheetBody.scrollTop = 120;
      if (typing) {
        const notes = document.createElement("textarea");
        document.body.append(notes);
        onTestFinished(() => {
          notes.remove();
        });
        notes.focus();
      }
      fireEvent.click(screen.getByRole("button", { name: "Done b" }));
      await act(async () => {
        held.answer();
        await Promise.resolve();
      });
      sheetBody.scrollTop = 90;
      boxes({ row: [-250, -200], line: [-250, -200], body: [80, 680] });
      act(() => {
        held.reread();
      });
      await screen.findByRole("status");
      return body;
    }

    it("undoes the clamp in a panel's body by its own scroll", async () => {
      expect(await panelLowered()).toHaveBeenCalledExactlyOnceWith({
        top: -100,
        behavior: "instant",
      });
    });

    it("undoes it in a panel's body though a field has focus: no sheet sits there, and no keyboard", async () => {
      expect(await panelLowered(true)).toHaveBeenCalledExactlyOnceWith({
        top: -100,
        behavior: "instant",
      });
    });

    it.each([
      ["100 of room", 300, { top: 100, behavior: "instant" }],
      ["none", 400, undefined],
    ] as const)(
      "asks to scroll no further than a panel's body has left: %s, where 150 was computed",
      async (_room, scrollTop, asked) => {
        // A positive shift: the row began in view, and the sentence is drawn 150 lower.
        boxes({ row: [100, 300], line: [100, 300], body: [80, 680] });
        const body = vi.fn();
        Element.prototype.scrollBy = body;
        const held = setup({ slow: true, inSheet: true });
        const sheetBody = document.querySelector<HTMLElement>("[data-sheet-body]");
        if (sheetBody === null) throw new Error("no panel body");
        Object.defineProperty(sheetBody, "scrollHeight", { value: 1000, configurable: true });
        Object.defineProperty(sheetBody, "clientHeight", { value: 600, configurable: true });
        sheetBody.scrollTop = scrollTop;
        fireEvent.click(screen.getByRole("button", { name: "Done b" }));
        await act(async () => {
          held.answer();
          await Promise.resolve();
        });
        boxes({ row: [250, 300], line: [250, 300], body: [80, 680] });
        act(() => {
          held.reread();
        });
        await screen.findByRole("status");
        if (asked === undefined) expect(body).not.toHaveBeenCalled();
        else expect(body).toHaveBeenCalledExactlyOnceWith(asked);
      },
    );

    it("leaves a lowering alone when a field had focus as the row left: its keyboard went", async () => {
      const { scrollBy } = await lowered(
        1000,
        900,
        { row: [100, 300], line: [200, 250] },
        undefined,
        "textarea",
      );
      expect(scrollBy).not.toHaveBeenCalled();
    });

    it("still undoes it when only a dialog's own panel had focus", async () => {
      const { scrollBy } = await lowered(
        1000,
        900,
        { row: [100, 300], line: [200, 250] },
        undefined,
        "dialog",
      );
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 100, behavior: "instant" });
    });

    it("leaves a lowering alone when a field was typed in during the press, though a tap moved focus off it", async () => {
      const { scrollBy } = await lowered(
        1000,
        900,
        { row: [100, 300], line: [200, 250] },
        undefined,
        "typedAfterPress",
      );
      expect(scrollBy).not.toHaveBeenCalled();
    });

    it("does not count a field focused and left before the press", async () => {
      const { scrollBy } = await lowered(
        1000,
        900,
        { row: [100, 300], line: [200, 250] },
        undefined,
        "typedBeforePress",
      );
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 100, behavior: "instant" });
    });

    /* #340: the keyboard kept the browser's lowering, so the thumb's point moved up the content. */
    it.each([
      // In view: the page lowered 244; the tap, at 214 on the screen, is at 970 in the lowered
      // view, in the sentence's upper edge (963..1005). Its middle, 984, goes 14 down to it;
      // the stale tap, 1214, asked -230.
      ["in view", [-37, 249], [207, 249], 14],
      // Above the view at 1000, its foot at 1050: the foot rule asks -45, the stale tap -230;
      // the tap now sits 14 above the middle, which wins.
      ["above the view", [-300, 50], [207, 249], 14],
    ] as const)(
      "reads the tap in the view the member sees after a kept lowering: %s",
      async (_arm, row, line, asked) => {
        clearing("0px", "56px");
        const scrollBy = boxes({ row: [...row], button: [200, 230], line: [...line] });
        const held = setup({ slow: true });
        scrolledTo(1000);
        fireEvent.click(screen.getByRole("button", { name: "Done b" }), {
          detail: 1,
          clientY: 214,
        });
        const field = document.createElement("textarea");
        const dialog = document.createElement("div");
        dialog.tabIndex = -1;
        document.body.append(field, dialog);
        onTestFinished(() => {
          field.remove();
          dialog.remove();
        });
        field.focus();
        dialog.focus();
        await act(async () => {
          held.answer();
          await Promise.resolve();
        });
        dialog.blur();
        scrolledTo(756);
        boxes({ row: [...line], button: [200, 230], line: [...line] });
        act(() => {
          held.reread();
        });
        await screen.findByRole("status");
        expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: asked, behavior: "instant" });
      },
    );

    it("forgets a field typed in during an earlier press when the next press begins", async () => {
      const scrollBy = boxes({ row: [100, 300], line: [100, 300] });
      const held = setup({ slow: true });
      scrolledTo(1000);
      fireEvent.click(screen.getByRole("button", { name: "Done a" }));
      const field = document.createElement("textarea");
      document.body.append(field);
      onTestFinished(() => {
        field.remove();
      });
      field.focus();
      field.blur();
      await act(async () => {
        held.answer();
        await Promise.resolve();
      });
      act(() => {
        held.reread();
      });
      await screen.findByText("Done a.");
      scrollBy.mockClear();

      fireEvent.click(screen.getByRole("button", { name: "Done b" }));
      await act(async () => {
        held.answer();
        await Promise.resolve();
      });
      scrolledTo(900);
      boxes({ row: [200, 250], line: [200, 250] });
      act(() => {
        held.reread();
      });
      await screen.findByText("Done b.");
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 100, behavior: "instant" });
    });

    it.each([
      ["100 of room", 2000, { top: 100, behavior: "instant" }],
      ["none", 1900, undefined],
    ] as const)(
      "asks to scroll no further than the page has left: %s, where 132 was computed",
      async (_room, height, asked) => {
        // 768 in view at 1132: the page's foot is at 1900.
        const scrollBy = boxes({ row: [100, 300], line: [100, 300] });
        const held = setup({ slow: true });
        scrolledTo(1132);
        fireEvent.click(screen.getByRole("button", { name: "Done b" }));
        await act(async () => {
          held.answer();
          await Promise.resolve();
        });
        boxes({ row: [232, 282], line: [232, 282] });
        Object.defineProperty(document.documentElement, "scrollHeight", {
          value: height,
          configurable: true,
        });
        act(() => {
          held.reread();
        });
        await screen.findByRole("status");
        if (asked === undefined) expect(scrollBy).not.toHaveBeenCalled();
        else expect(scrollBy).toHaveBeenCalledExactlyOnceWith(asked);
      },
    );
  });

  describe("scroll anchoring", () => {
    const anchoring = () => document.documentElement.style.getPropertyValue("overflow-anchor");
    /* A tap on Done b, whose change is answered and whose re-read is still out. */
    async function tappedAndWaiting(props: { inSheet?: boolean } = {}) {
      boxes({ row: [-300, -100], line: [-300, -250] });
      const held = setup({ slow: true, ...props });
      fireEvent.click(screen.getByRole("button", { name: "Done b" }));
      await act(async () => {
        held.answer();
        await Promise.resolve();
      });
      return held;
    }

    it("is off while the re-read is out after a tap, so the browser's hold and this one do not add up", async () => {
      const held = await tappedAndWaiting();
      expect(anchoring()).toBe("none");
      act(() => {
        held.reread();
      });
      await screen.findByRole("status");
      expect(anchoring()).toBe("");
    });

    it("is left on for a key press that noted a button: its focus scrolls, and Chromium anchors", async () => {
      boxes({ row: [-300, -100], line: [-300, -250] });
      const user = userEvent.setup();
      const held = setup({ slow: true });
      await pressByKey(user, screen.getByRole("button", { name: "Done b" }));
      await act(async () => {
        held.answer();
        await Promise.resolve();
      });
      expect(anchoring()).toBe("");
    });

    it("is off while the re-read is out after a tap that focused its button, and heldForRow says so", async () => {
      boxes({ row: [-300, -100], line: [-300, -250] });
      const held = setup({ slow: true });
      const done = screen.getByRole("button", { name: "Done b" });
      done.focus();
      fireEvent.click(done, { detail: 1, clientY: 330 });
      await focusDropped();
      await act(async () => {
        held.answer();
        await Promise.resolve();
      });
      expect(anchoring()).toBe("none");
      expect(heldForRow(document.documentElement)).toBe(true);
      act(() => {
        held.reread();
      });
      await screen.findByRole("status");
      expect(anchoring()).toBe("");
    });

    it("is off on a panel's body, where that is what scrolls", async () => {
      await tappedAndWaiting({ inSheet: true });
      expect(anchoring()).toBe("");
      expect(document.querySelector("[data-sheet-body]")).toHaveStyle({
        "overflow-anchor": "none",
      });
    });

    it.each([
      ["a new press", () => fireEvent.click(screen.getByRole("button", { name: "Outside" }))],
      ["a clear", () => fireEvent.click(screen.getByRole("button", { name: "Clear" }))],
      [
        "leaving the page",
        () => {
          cleanup();
        },
      ],
    ])("comes back at %s, whatever became of the re-read", async (_what, then) => {
      await tappedAndWaiting();
      expect(anchoring()).toBe("none");
      then();
      expect(anchoring()).toBe("");
    });
  });

  it("scrolls a panel's body, not the page behind it, for a row in one", async () => {
    const page = boxes({ row: [-300, -100], line: [-300, -250] });
    const body = vi.fn();
    Element.prototype.scrollBy = body;
    const held = setup({ inSheet: true });
    const sheetBody = document.querySelector("[data-sheet-body]");
    expect(sheetBody).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    expect(body).toHaveBeenCalledExactlyOnceWith({ top: -150, behavior: "instant" });
    expect(page).not.toHaveBeenCalled();
  });

  it("counts a row under the banner and the sync row as above the screen", async () => {
    clearing("60px");
    const scrollBy = boxes({ row: [30, 230], line: [30, 80] });
    const held = setup();
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -150, behavior: "instant" });
  });

  it("scrolls nothing for a row whose top is clear of the banner", async () => {
    clearing("60px");
    const scrollBy = boxes({ row: [70, 270], line: [70, 120] });
    const held = setup();
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("scrolls nothing for a row that left with no press of the member's", async () => {
    const scrollBy = boxes({ row: [-300, -100], line: [-300, -250] });
    const held = setup({ unpressed: true });
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("forgets a refusal whose row stayed, so a later read draws no old sentence or scroll", async () => {
    const scrollBy = boxes({ row: [-300, -100], line: [-300, -250] });
    const held = setup({ refuses: true });
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    await act(async () => {
      held.answer();
      await Promise.resolve();
    });
    // The re-read kept the row, so the list clears the refusal.
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    // Another admin's change drops it later, with no press of this member's.
    fireEvent.click(screen.getByRole("button", { name: "Drop b" }));
    expect(screen.queryByRole("status")).toBeNull();
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("forgets a refusal whose row stayed once the re-read lands, and gives anchoring back", async () => {
    const scrollBy = boxes({ row: [-300, -100], line: [-300, -250] });
    const held = setup({ refuses: true, slow: true });
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    await act(async () => {
      held.answer();
      await Promise.resolve();
    });
    expect(document.documentElement.style.getPropertyValue("overflow-anchor")).toBe("none");
    act(() => {
      held.reread();
    });
    await waitFor(() => {
      expect(document.documentElement.style.getPropertyValue("overflow-anchor")).toBe("");
    });
    // Another admin's change drops it later, with no press of this member's.
    fireEvent.click(screen.getByRole("button", { name: "Drop b" }));
    expect(screen.queryByRole("status")).toBeNull();
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("gives anchoring back, and drops the measurement, when the re-read fails", async () => {
    const scrollBy = boxes({ row: [-300, -100], line: [-300, -250] });
    const held = setup({ fails: true, slow: true });
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    await act(async () => {
      held.answer();
      await Promise.resolve();
    });
    expect(document.documentElement.style.getPropertyValue("overflow-anchor")).toBe("none");
    act(() => {
      held.reread();
    });
    await waitFor(() => {
      expect(document.documentElement.style.getPropertyValue("overflow-anchor")).toBe("");
    });
    // A later read, with no press, drops the row: no stale measurement to scroll by.
    fireEvent.click(screen.getByRole("button", { name: "Drop b" }));
    await screen.findByRole("status");
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("keeps the focus of a sentence as rows are added around it", async () => {
    const user = userEvent.setup();
    const held = setup();
    await pressByKey(user, screen.getByRole("button", { name: "Done b" }));
    await focusDropped();
    act(() => {
      held.answer();
    });
    const line = await screen.findByRole("status");
    expect(line).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "Append" }));
    fireEvent.click(screen.getByRole("button", { name: "Prepend" }));
    expect(await screen.findByText("z")).toBeInTheDocument();
    expect(screen.getByText("y")).toBeInTheDocument();
    expect(screen.getByRole("status")).toBe(line);
    expect(line).toHaveFocus();
    // Still between a and c, whatever came in around it.
    expect(order()).toEqual(["y", "a", "Done b.", "c", "z"]);
  });

  it("goes between the rows that stay when a row above it leaves in the same read", async () => {
    const user = userEvent.setup();
    const held = setup({ start: ["a", "b", "c", "d"], dropsToo: "b" });
    await pressByKey(user, screen.getByRole("button", { name: "Done c" }));
    await focusDropped();
    act(() => {
      held.answer();
    });
    const line = await screen.findByRole("status");
    expect(order()).toEqual(["a", "Done c.", "d"]);
    expect(line).toHaveFocus();
  });

  it("goes between them with no press of the member's noted", async () => {
    const held = setup({ start: ["a", "b", "c", "d"], dropsToo: "b", unpressed: true });
    fireEvent.click(screen.getByRole("button", { name: "Done c" }));
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    expect(order()).toEqual(["a", "Done c.", "d"]);
  });

  it("goes by its index when the list was read again, whose old rows mean nothing", async () => {
    const held = setup({
      start: ["a", "b", "c", "d"],
      dropsToo: "a",
      replaced: true,
      unpressed: true,
    });
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    expect(order()).toEqual(["c", "Done b.", "d"]);
  });

  it("takes focus once for a sentence, whatever remounts it, not out of the next press", async () => {
    const user = userEvent.setup();
    const held = setup();
    await pressByKey(user, screen.getByRole("button", { name: "Done b" }));
    await focusDropped();
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");

    // The next press, in flight with its button disabled and focus dropped.
    await pressByKey(user, screen.getByRole("button", { name: "Done c" }));
    await focusDropped();
    fireEvent.click(screen.getByRole("button", { name: "Remount" }));
    expect(screen.getByRole("status")).not.toHaveFocus();
    expect(document.body).toHaveFocus();
  });
});

/* A row that saved a change is said once the re-read has failed (D-315-5, D-315-7). */
describe("useLeftRow saved rows", () => {
  function Saved() {
    const rows = useLeftRow();
    const leave = (id: string, tone?: "info") => () => {
      rows.leave({ list: "l", id, at: 0 }, `${id} saved.`, tone);
    };
    return (
      <div>
        <button type="button" onClick={leave("a")}>
          Leave a
        </button>
        <button type="button" onClick={leave("b")}>
          Leave b
        </button>
        <button type="button" onClick={leave("c", "info")}>
          Refuse c
        </button>
        <button
          type="button"
          onClick={() => {
            rows.failed("reload");
          }}
        >
          Fail reload
        </button>
        <button
          type="button"
          onClick={() => {
            rows.failed("poll");
          }}
        >
          Fail poll
        </button>
        <button
          type="button"
          onClick={() => {
            rows.failed();
          }}
        >
          Fail
        </button>
        <button
          type="button"
          onClick={() => {
            rows.fresh();
          }}
        >
          Fresh
        </button>
        <button
          type="button"
          onClick={() => {
            rows.clear();
          }}
        >
          Clear
        </button>
        <p data-testid="a">{rows.said("l", "a") ?? "-"}</p>
        <p data-testid="b">{rows.said("l", "b") ?? "-"}</p>
        <p data-testid="c">{rows.said("l", "c") ?? "-"}</p>
      </div>
    );
  }

  const press = (name: string) => {
    fireEvent.click(screen.getByRole("button", { name }));
  };
  const said = (id: string) => screen.getByTestId(id).textContent;

  it("says nothing of a saved row until a re-read has failed", () => {
    render(<Saved />);
    press("Leave a");
    expect(said("a")).toBe("-");
    press("Fail reload");
    expect(said("a")).toBe("a saved.");
  });

  it("says a failure that names no read too, as the other lists call it", () => {
    render(<Saved />);
    press("Leave a");
    press("Fail");
    expect(said("a")).toBe("a saved.");
  });

  it("says nothing after a failed poll", () => {
    render(<Saved />);
    press("Leave a");
    press("Fail poll");
    expect(said("a")).toBe("-");
  });

  it("never says a refusal, which the sentence tells", () => {
    render(<Saved />);
    press("Refuse c");
    press("Fail reload");
    expect(said("c")).toBe("-");
  });

  it("forgets the rows when the list is read whole", () => {
    render(<Saved />);
    press("Leave a");
    press("Fail reload");
    press("Fresh");
    expect(said("a")).toBe("-");
    // And one saved after it is said only by the next failure.
    press("Leave b");
    expect(said("b")).toBe("-");
  });

  it("keeps the rows through a clear, which is a new press or a sentence going", () => {
    render(<Saved />);
    press("Leave a");
    press("Fail reload");
    press("Clear");
    expect(said("a")).toBe("a saved.");
  });

  it("says two rows saved across two failures, and holds the first as the second is saved", () => {
    render(<Saved />);
    press("Leave a");
    press("Fail reload");
    press("Leave b");
    expect(said("a")).toBe("a saved.");
    expect(said("b")).toBe("-");
    press("Fail reload");
    expect(said("a")).toBe("a saved.");
    expect(said("b")).toBe("b saved.");
  });
});

/* Doors, each with notes: a note's sentence is drawn among the doors when its door goes too (D-328-6). */
function Doors({ held }: { held: Held }) {
  const rows = useLeftRow();
  const [doors, setDoors] = useState([
    { id: "d1", notes: ["n1"] },
    { id: "d2", notes: ["n2", "n3"] },
    { id: "d3", notes: ["n4"] },
  ]);
  const goneDoor = rows.placed(
    "doors",
    doors.map((door) => door.id),
  );
  return (
    <ul>
      {withLeftLine(
        doors,
        goneDoor,
        (door) => door.id,
        (door) => {
          const goneNote = rows.placed(
            `door:${door.id}`,
            door.notes.map((note) => note),
          );
          return (
            <li {...leftRowAttr("doors", door.id)}>
              door {door.id}
              <ul>
                {withLeftLine(
                  door.notes,
                  goneNote,
                  (note) => note,
                  (note, at) => (
                    <li {...leftRowAttr(`door:${door.id}`, note)}>
                      <button
                        type="button"
                        onClick={() => {
                          rows.notePress();
                          void new Promise<void>((resolve) => {
                            held.answer = resolve;
                          }).then(() => {
                            rows.leave({ list: `door:${door.id}`, id: note, at }, `Done ${note}.`);
                            setDoors((current) => current.filter((other) => other.id !== door.id));
                          });
                        }}
                      >
                        {`Done ${note}`}
                      </button>
                    </li>
                  ),
                  (left) => (
                    <LeftLine rows={rows} left={left} />
                  ),
                )}
              </ul>
            </li>
          );
        },
        (left) => (
          <LeftLine rows={rows} left={left} />
        ),
      )}
    </ul>
  );
}

describe("useLeftRow with rows inside rows (D-328-6)", () => {
  it("draws the sentence among the doors, focused, when the note's door goes in the same read", async () => {
    const user = userEvent.setup();
    const held = { answer: () => undefined, reread: () => undefined };
    render(<Doors held={held} />);
    await pressByKey(user, screen.getByRole("button", { name: "Done n3" }));
    act(() => {
      held.answer();
    });
    const line = await screen.findByRole("status");
    expect(line).toHaveFocus();
    const among = line.closest("li")?.parentElement;
    expect(among?.children).toHaveLength(3);
    expect(among?.children[1]).toContainElement(line);
    expect(screen.getAllByText(/^door d/).map((door) => door.textContent)).toEqual([
      expect.stringContaining("d1"),
      expect.stringContaining("d3"),
    ]);
  });
});

/* A failed re-read gives focus back only to the press whose change it answers (#355). */
describe("useLeftRow after a re-read that failed, and whose press it was", () => {
  /* Two rows, on the page or in a panel; their steps are in a sheet of their own, as a confirm is. */
  function Presses({ inPanel, beside }: { inPanel: boolean; beside?: ReactNode }) {
    const rows = useLeftRow();
    const [ids, setIds] = useState(["a", "b"]);
    return (
      <>
        <div {...(inPanel ? { role: "dialog", "aria-label": "Panel" } : {})}>
          <p>Blank</p>
          <button type="button">Edit</button>
          {beside}
          {withLeftLine(
            ids,
            rows.placed("list", ids),
            (id) => id,
            (id) => (
              <div {...leftRowAttr("list", id)}>
                <button
                  type="button"
                  onClick={() => {
                    rows.notePress();
                  }}
                >
                  {`Done ${id}`}
                </button>
              </div>
            ),
            (left) => (
              <LeftLine rows={rows} left={left} as="div" />
            ),
          )}
        </div>
        <div role="dialog" aria-label="Sheet">
          <button
            type="button"
            onClick={() => {
              rows.leave({ list: "list", id: "a", at: 0 }, "Done a.");
            }}
          >
            Save a
          </button>
          <button
            type="button"
            onClick={() => {
              rows.leave({ list: "list", id: "b", at: 1 }, "Done b.");
            }}
          >
            Save b
          </button>
          <button type="button">Keep it</button>
          <button
            type="button"
            onClick={() => {
              rows.giveBack();
            }}
          >
            Refuse
          </button>
          <button
            type="button"
            onClick={() => {
              rows.failed("poll");
            }}
          >
            Fail a poll
          </button>
          <button
            type="button"
            onClick={() => {
              rows.fresh();
            }}
          >
            Land a read
          </button>
          <button
            type="button"
            onClick={() => {
              setIds(["b"]);
            }}
          >
            Drop a
          </button>
          <button
            type="button"
            onClick={() => {
              rows.failed("reload");
              rows.giveBack();
            }}
          >
            Fail
          </button>
        </div>
      </>
    );
  }

  /* Each step a click on a control by name, or on blank page; the page holds focus as the read fails. */
  function run(steps: string[], last: string | null = "Fail") {
    for (const step of last === null ? steps : [...steps, last]) {
      const target = screen.getByText(step);
      if (target instanceof HTMLButtonElement) target.focus();
      if (step === last) target.blur();
      fireEvent.click(target);
    }
  }

  describe.each([
    ["on the page", false],
    ["in a panel", true],
  ])("%s", (_where, inPanel) => {
    it.each([
      ["its change saved", ["Done a", "Save a"]],
      ["blank page was clicked since", ["Done a", "Save a", "Blank"]],
      ["an earlier failure was not its own", ["Done a", "Fail", "Done a", "Save a"]],
      ["an earlier press's change saved first", ["Done b", "Done a", "Save b", "Save a"]],
      ["an earlier press's change saved after it", ["Done b", "Done a", "Save a", "Save b"]],
    ])("goes to the pressed control when %s", (_when, steps) => {
      render(<Presses inPanel={inPanel} />);
      run(steps);
      expect(screen.getByRole("button", { name: "Done a" })).toHaveFocus();
    });

    it.each([
      ["its sheet was cancelled", ["Done a", "Keep it"]],
      ["another control was pressed after its change saved", ["Done a", "Save a", "Edit"]],
      ["another control was pressed while its change saved", ["Done a", "Edit", "Save a"]],
      ["the change was an earlier press's", ["Done a", "Done b", "Keep it", "Save a"]],
      ["an earlier press had saved", ["Done a", "Save a", "Done b", "Keep it"]],
      [
        "it was cancelled after an earlier one on its row saved",
        ["Done b", "Done a", "Save a", "Done a", "Keep it", "Save b"],
      ],
      [
        "a read since showed its change, and the failed one is an earlier press's",
        ["Done b", "Done a", "Save a", "Land a read", "Save b"],
      ],
    ])("stays on the page when %s", (_when, steps) => {
      render(<Presses inPanel={inPanel} />);
      run(steps);
      expect(document.body).toHaveFocus();
    });
  });

  it("goes to the pressed control on a refusal after a failure that was not its own", () => {
    render(<Presses inPanel={false} />);
    run(["Done a", "Fail", "Done a"], "Refuse");
    expect(screen.getByRole("button", { name: "Done a" })).toHaveFocus();
  });

  it("stays on the page when a later read drops the row of a press it was not given back to", () => {
    render(<Presses inPanel={false} />);
    run(["Done a", "Save a", "Edit", "Fail"], "Drop a");
    expect(screen.getByText("Done a.")).toBeInTheDocument();
    expect(document.body).toHaveFocus();
  });

  it("goes to the pressed control on a refusal after a poll failed", () => {
    render(<Presses inPanel={false} />);
    run(["Done a", "Fail a poll"], "Refuse");
    expect(screen.getByRole("button", { name: "Done a" })).toHaveFocus();
  });

  it.each([
    ["a link", <a key="other" href="#other" data-testid="other" />],
    ["a text field", <input key="other" data-testid="other" />],
    ["a select", <select key="other" data-testid="other" />],
    ["a note's field", <textarea key="other" data-testid="other" />],
    [
      "the label of a button",
      <button key="other" type="button">
        <span data-testid="other">Show more</span>
      </button>,
    ],
  ])("stays on the page when %s was pressed after its change saved", (_what, beside) => {
    render(<Presses inPanel={false} beside={beside} />);
    run(["Done a", "Save a"]);
    expect(screen.getByRole("button", { name: "Done a" })).toHaveFocus();

    run(["Done a", "Save a"], null);
    fireEvent.click(screen.getByTestId("other"));
    run([]);
    expect(document.body).toHaveFocus();
  });

  it("takes a click on the document itself for no control", () => {
    render(<Presses inPanel={false} />);
    const button = screen.getByRole("button", { name: "Done a" });
    button.focus();
    fireEvent.click(button);
    fireEvent.click(screen.getByRole("button", { name: "Save a" }));
    fireEvent.click(document);
    button.blur();
    fireEvent.click(screen.getByRole("button", { name: "Fail" }));
    expect(button).toHaveFocus();
  });
});
