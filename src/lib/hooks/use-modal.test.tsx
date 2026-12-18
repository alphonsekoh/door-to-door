import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState, type ReactNode, type RefObject } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { modalsOpened, useModal } from "@/lib/hooks/use-modal";

function Sheet({
  label,
  onClose,
  focusSecond = false,
  children,
}: {
  label: string;
  onClose: () => void;
  focusSecond?: boolean;
  children?: ReactNode;
}) {
  const second = useRef<HTMLButtonElement>(null);
  const { overlay, panel } = useModal(onClose, focusSecond ? second : undefined);
  return (
    <div ref={overlay}>
      <button type="button" aria-label={`Backdrop ${label}`} onClick={onClose} />
      <div ref={panel} tabIndex={-1} role="dialog" aria-label={label}>
        <button type="button">{label} first</button>
        <button type="button" disabled>
          {label} disabled
        </button>
        <button ref={second} type="button">
          {label} second
        </button>
        <input aria-label={`${label} last`} />
        {children}
      </div>
    </div>
  );
}

/* A page with a trigger, and a sheet that can raise a confirm of its own. */
function Page({ onSheetClose = vi.fn<() => void>() }: { onSheetClose?: () => void }) {
  const [sheet, setSheet] = useState(false);
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <main>
        <button
          type="button"
          onClick={() => {
            setSheet(true);
          }}
        >
          Open
        </button>
      </main>
      {sheet ? (
        <Sheet
          label="Sheet"
          onClose={() => {
            onSheetClose();
            setSheet(false);
          }}
        >
          <button
            type="button"
            onClick={() => {
              setConfirm(true);
            }}
          >
            Delete
          </button>
          {confirm ? (
            <Sheet
              label="Confirm"
              onClose={() => {
                setConfirm(false);
              }}
            >
              {/* As a confirmed delete does: the sheet goes, taking the confirm with it. */}
              <button
                type="button"
                onClick={() => {
                  setSheet(false);
                }}
              >
                Confirm and close
              </button>
            </Sheet>
          ) : null}
        </Sheet>
      ) : null}
    </>
  );
}

afterEach(() => {
  document.body.style.overflow = "";
});

describe("useModal", () => {
  it("counts each modal opened, a confirm raised from a sheet too, and not a close (D-350-2)", async () => {
    const user = userEvent.setup();
    const before = modalsOpened();
    render(<Page />);
    expect(modalsOpened()).toBe(before);
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(modalsOpened()).toBe(before + 1);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(modalsOpened()).toBe(before + 2);
    await user.keyboard("{Escape}");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(modalsOpened()).toBe(before + 2);
  });

  it("moves focus into the dialog on open, onto the panel by default", async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("dialog", { name: "Sheet" })).toHaveFocus();
  });

  it("focuses the control the caller names instead", () => {
    render(<Sheet label="Sheet" onClose={vi.fn()} focusSecond />);
    expect(screen.getByRole("button", { name: "Sheet second" })).toHaveFocus();
  });

  it("opens without scrolling to the control it focuses, so it opens at its top", () => {
    const focused = vi.spyOn(HTMLElement.prototype, "focus");
    render(<Sheet label="Sheet" onClose={vi.fn()} focusSecond />);
    expect(focused.mock.contexts).toEqual([screen.getByRole("button", { name: "Sheet second" })]);
    expect(focused).toHaveBeenCalledWith({ preventScroll: true });
    focused.mockRestore();
  });

  it("cycles Tab through the dialog's enabled controls and wraps at both ends", async () => {
    const user = userEvent.setup();
    render(<Sheet label="Sheet" onClose={vi.fn()} />);
    const first = screen.getByRole("button", { name: "Sheet first" });
    const second = screen.getByRole("button", { name: "Sheet second" });
    const last = screen.getByRole("textbox", { name: "Sheet last" });

    await user.tab();
    expect(first).toHaveFocus();
    await user.tab();
    expect(second).toHaveFocus();
    await user.tab();
    expect(last).toHaveFocus();
    await user.tab();
    expect(first).toHaveFocus();
    await user.tab({ shift: true });
    expect(last).toHaveFocus();
    await user.tab({ shift: true });
    expect(second).toHaveFocus();
  });

  it("sends Shift+Tab from the panel itself to the last control", async () => {
    const user = userEvent.setup();
    render(<Sheet label="Sheet" onClose={vi.fn()} />);
    await user.tab({ shift: true });
    expect(screen.getByRole("textbox", { name: "Sheet last" })).toHaveFocus();
  });

  it("never lets Tab reach the backdrop", async () => {
    const user = userEvent.setup();
    render(<Sheet label="Sheet" onClose={vi.fn()} />);
    for (let i = 0; i < 6; i += 1) {
      await user.tab();
      expect(screen.getByRole("button", { name: "Backdrop Sheet" })).not.toHaveFocus();
    }
  });

  it("holds focus on a panel with nothing to tab to", async () => {
    function Empty() {
      const { overlay, panel } = useModal(vi.fn());
      return (
        <div ref={overlay}>
          <div ref={panel} tabIndex={-1} role="dialog" aria-label="Empty">
            Nothing here.
          </div>
        </div>
      );
    }
    const user = userEvent.setup();
    render(<Empty />);
    await user.tab();
    expect(screen.getByRole("dialog", { name: "Empty" })).toHaveFocus();
  });

  it("closes on Escape and returns focus to the button that opened it", async () => {
    const user = userEvent.setup();
    const onSheetClose = vi.fn();
    render(<Page onSheetClose={onSheetClose} />);
    await user.click(screen.getByRole("button", { name: "Open" }));
    await user.keyboard("{Escape}");

    expect(onSheetClose).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open" })).toHaveFocus();
  });

  describe("when what opened it has moved", () => {
    async function closeWithTriggerAt(
      top: number,
      bottom: number,
      margins: { top?: string; bottom?: string } = {},
    ) {
      const user = userEvent.setup();
      render(<Page />);
      const open = screen.getByRole("button", { name: "Open" });
      await user.click(open);
      const real = window.getComputedStyle.bind(window);
      vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
        const style = real(element, pseudo);
        if (element !== open) return style;
        return new Proxy(style, {
          get: (target, key) => {
            if (key === "scrollMarginTop") return margins.top ?? "0px";
            if (key === "scrollMarginBottom") return margins.bottom ?? "0px";
            const value: unknown = Reflect.get(target, key);
            return typeof value === "function" ? (value.bind(target) as unknown) : value;
          },
        });
      });
      vi.spyOn(open, "getBoundingClientRect").mockImplementation(() =>
        DOMRect.fromRect({ y: top, height: bottom - top, width: 80 }),
      );
      const scrolled = vi
        .spyOn(Element.prototype, "scrollIntoView")
        .mockImplementation(() => undefined);
      await user.keyboard("{Escape}");
      expect(open).toHaveFocus();
      return scrolled;
    }

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("scrolls it into view when it is below the screen", async () => {
      const scrolled = await closeWithTriggerAt(984, 1028);
      expect(scrolled).toHaveBeenCalledWith({ block: "nearest" });
      expect(scrolled.mock.contexts).toEqual([screen.getByRole("button", { name: "Open" })]);
    });

    it("scrolls it into view when it is above the screen", async () => {
      const scrolled = await closeWithTriggerAt(-80, -36);
      expect(scrolled).toHaveBeenCalledOnce();
    });

    it("scrolls it into view when it is on screen but under what its scroll margin keeps clear", async () => {
      const scrolled = await closeWithTriggerAt(700, 760, { bottom: "96px" });
      expect(scrolled).toHaveBeenCalledWith({ block: "nearest" });
    });

    it("ignores its top margin while it is whole on screen", async () => {
      const scrolled = await closeWithTriggerAt(20, 64, { top: "56px" });
      expect(scrolled).not.toHaveBeenCalled();
    });

    it("leaves the page where it is while the trigger is clear of its margins", async () => {
      const scrolled = await closeWithTriggerAt(100, 600, { top: "56px", bottom: "96px" });
      expect(scrolled).not.toHaveBeenCalled();
    });

    it("judges and scrolls the row a 1px opener scrolls together with, not the opener", async () => {
      const user = userEvent.setup();
      render(<Page />);
      const row = screen.getByRole("main");
      row.setAttribute("data-scroll-together", "");
      const open = screen.getByRole("button", { name: "Open" });
      await user.click(open);
      const real = window.getComputedStyle.bind(window);
      vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
        const style = real(element, pseudo);
        if (element !== row) return style;
        return new Proxy(style, {
          get: (target, key) => {
            if (key === "scrollMarginBottom") return "96px";
            const value: unknown = Reflect.get(target, key);
            return typeof value === "function" ? (value.bind(target) as unknown) : value;
          },
        });
      });
      // The 1px opener sits well clear; its row's foot is under the nav's room.
      vi.spyOn(open, "getBoundingClientRect").mockImplementation(() =>
        DOMRect.fromRect({ y: 100, height: 1, width: 1 }),
      );
      vi.spyOn(row, "getBoundingClientRect").mockImplementation(() =>
        DOMRect.fromRect({ y: 700, height: 100, width: 300 }),
      );
      const scrolled = vi
        .spyOn(Element.prototype, "scrollIntoView")
        .mockImplementation(() => undefined);
      await user.keyboard("{Escape}");
      expect(open).toHaveFocus();
      expect(scrolled).toHaveBeenCalledWith({ block: "nearest" });
      expect(scrolled.mock.contexts).toEqual([row]);
    });

    it("leaves the page where it is while the trigger is on screen", async () => {
      const scrolled = await closeWithTriggerAt(100, 144);
      expect(scrolled).not.toHaveBeenCalled();
    });
  });

  it("leaves an Escape that ends an IME composition to the text field", () => {
    const onClose = vi.fn();
    render(<Sheet label="Sheet" onClose={onClose} />);
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape", isComposing: true });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("leaves WebKit's composition-ending Escape to the text field", () => {
    // Safari ends a composition with isComposing false and keyCode 229.
    const onClose = vi.fn();
    render(<Sheet label="Sheet" onClose={onClose} />);
    fireEvent.keyDown(screen.getByRole("textbox"), {
      key: "Escape",
      keyCode: 229,
      isComposing: false,
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("leaves other keys alone", () => {
    render(<Sheet label="Sheet" onClose={vi.fn()} />);
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    screen.getByRole("textbox").dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it("calls the latest onClose, not the one it opened with", async () => {
    const first = vi.fn();
    const latest = vi.fn();
    const { rerender } = render(<Sheet label="Sheet" onClose={first} />);
    rerender(<Sheet label="Sheet" onClose={latest} />);
    await userEvent.setup().keyboard("{Escape}");
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledOnce();
  });

  it("makes the page behind inert while open and wakes it on close", async () => {
    const user = userEvent.setup();
    render(<Page />);
    const main = screen.getByRole("main");
    await user.click(screen.getByRole("button", { name: "Open" }));

    expect(main).toHaveAttribute("inert");
    expect(screen.getByRole("dialog", { name: "Sheet" })).not.toHaveAttribute("inert");
    // The backdrop stays live: tapping it is how a sheet closes.
    expect(screen.getByRole("button", { name: "Backdrop Sheet" })).not.toHaveAttribute("inert");

    await user.click(screen.getByRole("button", { name: "Backdrop Sheet" }));
    expect(main).not.toHaveAttribute("inert");
  });

  it("does not wake something that was inert before it opened", () => {
    const asleep = document.createElement("div");
    asleep.setAttribute("inert", "");
    document.body.append(asleep);

    const { unmount } = render(<Sheet label="Sheet" onClose={vi.fn()} />);
    unmount();
    expect(asleep).toHaveAttribute("inert");
    asleep.remove();
  });

  it("stops the page scrolling while open and restores what was there", () => {
    document.body.style.overflow = "scroll";
    const { unmount } = render(<Sheet label="Sheet" onClose={vi.fn()} />);
    expect(document.body.style.overflow).toBe("hidden");
    unmount();
    expect(document.body.style.overflow).toBe("scroll");
  });

  it("does not try to return focus to a trigger that has gone", async () => {
    function Vanishing() {
      const [open, setOpen] = useState(false);
      return open ? (
        <Sheet
          label="Sheet"
          onClose={() => {
            setOpen(false);
          }}
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
          }}
        >
          Open
        </button>
      );
    }
    const user = userEvent.setup();
    render(<Vanishing />);
    await user.click(screen.getByRole("button", { name: "Open" }));
    await user.keyboard("{Escape}");
    // The new Open button is a different element; focus is not forced onto it.
    expect(screen.getByRole("button", { name: "Open" })).not.toHaveFocus();
  });

  describe("sending focus somewhere named on close", () => {
    /* A form whose Save opens a dialog about one of its fields. */
    function Form({ keepField = true }: { keepField?: boolean }) {
      const field = useRef<HTMLInputElement>(null);
      const [open, setOpen] = useState(false);
      return (
        <>
          <main>
            {keepField ? (
              <div data-scroll-together="" data-testid="together">
                <input ref={field} aria-label="Unit number" />
              </div>
            ) : null}
            <button
              type="button"
              onClick={() => {
                setOpen(true);
              }}
            >
              Save
            </button>
          </main>
          {open ? (
            <Named
              returnFocus={field}
              onClose={() => {
                setOpen(false);
              }}
            />
          ) : null}
        </>
      );
    }

    function Named({
      returnFocus,
      onClose,
    }: {
      returnFocus: RefObject<HTMLElement | null>;
      onClose: () => void;
    }) {
      const { overlay, panel } = useModal(onClose, undefined, true, returnFocus);
      return (
        <div ref={overlay}>
          <div ref={panel} tabIndex={-1} role="alertdialog" aria-label="Not saved" />
        </div>
      );
    }

    it("focuses the named field rather than what opened it, and brings it, and what is marked to go with it, into view", async () => {
      const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
      const user = userEvent.setup();
      render(<Form />);
      await user.click(screen.getByRole("button", { name: "Save" }));
      scrolled.mockClear();

      await user.keyboard("{Escape}");
      const field = screen.getByLabelText("Unit number");
      expect(field).toHaveFocus();
      expect(scrolled.mock.contexts).toEqual([screen.getByTestId("together")]);
      expect(scrolled).toHaveBeenCalledWith({ block: "nearest" });
      scrolled.mockRestore();
    });

    it("goes back to what opened it when the named field has gone", async () => {
      const user = userEvent.setup();
      const { rerender } = render(<Form />);
      await user.click(screen.getByRole("button", { name: "Save" }));
      rerender(<Form keepField={false} />);

      await user.keyboard("{Escape}");
      expect(screen.getByRole("button", { name: "Save" })).toHaveFocus();
    });

    describe("with its label", () => {
      type Kind = "input" | "textarea" | "select" | "radio";

      /* The field a dialog is about, under a <label> of its own, except for
         a radio, which is named by its group. */
      function Labelled({ kind }: { kind: Kind }) {
        const field = useRef<HTMLElement | null>(null);
        const [open, setOpen] = useState(false);
        const attach = (element: HTMLElement | null) => {
          field.current = element;
        };
        return (
          <>
            <main>
              <label htmlFor="unit">Unit number</label>
              {kind === "input" ? (
                <input id="unit" ref={attach} />
              ) : kind === "textarea" ? (
                <textarea id="unit" ref={attach} />
              ) : kind === "select" ? (
                <select id="unit" ref={attach}>
                  <option>One</option>
                </select>
              ) : (
                <button ref={attach} type="button" role="radio" aria-checked="false">
                  No response
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setOpen(true);
                }}
              >
                Save
              </button>
            </main>
            {open ? (
              <Named
                returnFocus={field}
                onClose={() => {
                  setOpen(false);
                }}
              />
            ) : null}
          </>
        );
      }

      /*
       * Lays the label out as a browser would, `from` px down the room it
       * scrolls in, and has a scroll move it as one does: `nearest` only
       * when part of it is out of the room, and `start` to the top of it.
       * Answers with every scroll made, on what and how.
       */
      function layOut(from: number) {
        const label = screen.getByText("Unit number");
        let top = from;
        vi.spyOn(label, "getBoundingClientRect").mockImplementation(() =>
          DOMRect.fromRect({ y: top, width: 200, height: 24 }),
        );
        const scrolls: string[] = [];
        vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (
          this: Element,
          options?: boolean | ScrollIntoViewOptions,
        ) {
          const block = typeof options === "object" ? options.block : undefined;
          const what = this === label ? "label" : "field";
          scrolls.push(`${what} ${String(block)}`);
          if (this !== label) return;
          if (block === "start" || top < 0) top = 0;
        });
        return scrolls;
      }

      async function sendFocusBack(kind: Kind, from: number) {
        const user = userEvent.setup();
        render(<Labelled kind={kind} />);
        await user.click(screen.getByRole("button", { name: "Save" }));
        const scrolls = layOut(from);
        await user.keyboard("{Escape}");
        return scrolls;
      }

      afterEach(() => {
        vi.restoreAllMocks();
      });

      it.each(["input", "textarea", "select"] as const)(
        "puts the label of a %s cut off at the top at the top, with the field under it",
        async (kind) => {
          const scrolls = await sendFocusBack(kind, -12);
          expect(screen.getByLabelText("Unit number")).toHaveFocus();
          expect(scrolls).toEqual(["field nearest", "label nearest", "label start"]);
          expect(screen.getByText("Unit number").getBoundingClientRect().top).toBe(0);
        },
      );

      it("leaves a label already in view where it is", async () => {
        const scrolls = await sendFocusBack("input", 80);
        expect(scrolls).toEqual(["field nearest", "label nearest"]);
        expect(screen.getByText("Unit number").getBoundingClientRect().top).toBe(80);
      });

      describe("a field taller than the screen", () => {
        async function sendFocusBackTo(top: number, bottom: number) {
          const user = userEvent.setup();
          render(<Labelled kind="radio" />);
          await user.click(screen.getByRole("button", { name: "Save" }));
          const field = screen.getByRole("radio", { name: "No response" });
          vi.spyOn(field, "getBoundingClientRect").mockImplementation(() =>
            DOMRect.fromRect({ y: top, height: bottom - top, width: 300 }),
          );
          const scrolled = vi
            .spyOn(Element.prototype, "scrollIntoView")
            .mockImplementation(() => undefined);
          await user.keyboard("{Escape}");
          return scrolled;
        }

        it("is not scrolled to line its foot up when part of it shows", async () => {
          const scrolled = await sendFocusBackTo(-1200, 400);
          expect(scrolled).not.toHaveBeenCalled();
        });

        it("goes to its top when none of it shows", async () => {
          const scrolled = await sendFocusBackTo(-2000, -100);
          expect(scrolled).toHaveBeenCalledOnce();
          expect(scrolled).toHaveBeenCalledWith({ block: "start" });
        });

        it("goes to its top when it lies wholly below the screen", async () => {
          const scrolled = await sendFocusBackTo(900, 2900);
          expect(scrolled).toHaveBeenCalledWith({ block: "start" });
        });
      });

      it("brings only the field into view when it has no label of its own", async () => {
        const scrolls = await sendFocusBack("radio", -12);
        expect(screen.getByRole("radio", { name: "No response" })).toHaveFocus();
        expect(scrolls).toEqual(["field nearest"]);
      });
    });
  });

  it("does nothing when its refs are never attached", () => {
    function Unattached() {
      useModal(vi.fn());
      return <p>Plain</p>;
    }
    render(<Unattached />);
    expect(document.body.style.overflow).toBe("");
    expect(screen.getByText("Plain")).not.toHaveFocus();
  });

  describe("a blocking modal", () => {
    function Blocker() {
      const action = useRef<HTMLButtonElement>(null);
      const { overlay, panel } = useModal(null, action);
      return (
        <div ref={overlay}>
          <div ref={panel} tabIndex={-1} role="alertdialog" aria-label="Blocked">
            <button ref={action} type="button">
              Leave
            </button>
          </div>
        </div>
      );
    }

    /* A sheet open beneath, the blocker raised over it, and a second sheet
       the page can open afterwards, as an effect or a late response might. */
    function Blocked({ blocked, late }: { blocked: boolean; late: boolean }) {
      const onClose = vi.fn();
      return (
        <>
          <main>
            <button type="button">Behind</button>
          </main>
          <Sheet label="Under" onClose={onClose} />
          {late ? <Sheet label="Late" onClose={onClose} /> : null}
          {blocked ? <Blocker /> : null}
        </>
      );
    }

    it("ignores Escape, and has nothing else to close it with", async () => {
      const user = userEvent.setup();
      render(<Blocker />);
      await user.keyboard("{Escape}");
      expect(screen.getByRole("alertdialog", { name: "Blocked" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Leave" })).toHaveFocus();
    });

    it("takes the keyboard from a sheet already open beneath it", async () => {
      const user = userEvent.setup();
      const { rerender } = render(<Blocked blocked={false} late={false} />);
      rerender(<Blocked blocked late={false} />);

      expect(screen.getByRole("button", { name: "Leave" })).toHaveFocus();
      expect(screen.getByRole("button", { name: "Under first" }).closest("[inert]")).not.toBeNull();
      await user.keyboard("{Escape}");
      await user.tab();
      expect(screen.getByRole("button", { name: "Leave" })).toHaveFocus();
    });

    it("keeps a sheet opened after it beneath it, unfocused and inert", async () => {
      const user = userEvent.setup();
      const { rerender } = render(<Blocked blocked late={false} />);
      rerender(<Blocked blocked late />);

      expect(screen.getByRole("button", { name: "Leave" })).toHaveFocus();
      expect(screen.getByRole("button", { name: "Late first" }).closest("[inert]")).not.toBeNull();
      expect(screen.getByRole("button", { name: "Leave" }).closest("[inert]")).toBeNull();
      await user.tab();
      expect(screen.getByRole("button", { name: "Leave" })).toHaveFocus();
    });

    it("keeps focus when a sheet beneath it closes", () => {
      // Late opens from Under, so closing it would hand focus back there.
      const { rerender } = render(<Blocked blocked={false} late={false} />);
      rerender(<Blocked blocked={false} late />);
      rerender(<Blocked blocked late />);
      rerender(<Blocked blocked late={false} />);

      expect(screen.getByRole("button", { name: "Leave" })).toHaveFocus();
      expect(screen.getByRole("button", { name: "Under first" }).closest("[inert]")).not.toBeNull();
    });

    it("makes a plain element that mounts after it inert, and wakes it when it goes", async () => {
      function Shell({ blocked, banner }: { blocked: boolean; banner: boolean }) {
        return (
          <div>
            <main>
              <button type="button">Behind</button>
            </main>
            {banner ? (
              <aside aria-label="Banner">
                <button type="button">Reload</button>
              </aside>
            ) : null}
            {blocked ? <Blocker /> : null}
          </div>
        );
      }
      const { rerender } = render(<Shell blocked banner={false} />);
      rerender(<Shell blocked banner />);
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Reload" }).closest("[inert]")).not.toBeNull();
      });
      expect(screen.getByRole("button", { name: "Leave" }).closest("[inert]")).toBeNull();

      rerender(<Shell blocked={false} banner />);
      expect(screen.getByRole("button", { name: "Reload" }).closest("[inert]")).toBeNull();
    });

    it("hands the page back to the sheet beneath when it goes", () => {
      const { rerender } = render(<Blocked blocked late={false} />);
      rerender(<Blocked blocked={false} late={false} />);
      // The sheet left open is the top now, so the page stays behind it.
      expect(screen.getByRole("main")).toHaveAttribute("inert");
      expect(screen.getByRole("button", { name: "Under first" }).closest("[inert]")).toBeNull();
    });
  });

  describe("with a confirm raised from a sheet", () => {
    async function openBoth() {
      const user = userEvent.setup();
      const onSheetClose = vi.fn();
      render(<Page onSheetClose={onSheetClose} />);
      await user.click(screen.getByRole("button", { name: "Open" }));
      await user.click(screen.getByRole("button", { name: "Delete" }));
      return { user, onSheetClose };
    }

    it("traps Tab inside the confirm, not the sheet beneath", async () => {
      const { user } = await openBoth();
      expect(screen.getByRole("dialog", { name: "Confirm" })).toHaveFocus();
      for (let i = 0; i < 5; i += 1) {
        await user.tab();
        expect(screen.getByRole("dialog", { name: "Confirm" })).toContainElement(
          document.activeElement instanceof HTMLElement ? document.activeElement : null,
        );
      }
    });

    it("makes the sheet inert while the confirm is up", async () => {
      await openBoth();
      expect(screen.getByRole("button", { name: "Sheet first" })).toHaveAttribute("inert");
      expect(screen.getByRole("button", { name: "Backdrop Sheet" })).toHaveAttribute("inert");
      expect(screen.getByRole("main")).toHaveAttribute("inert");
    });

    it("closes only the top layer on Escape and hands focus back to the sheet", async () => {
      const { user, onSheetClose } = await openBoth();
      await user.keyboard("{Escape}");

      expect(screen.queryByRole("dialog", { name: "Confirm" })).not.toBeInTheDocument();
      expect(screen.getByRole("dialog", { name: "Sheet" })).toBeInTheDocument();
      expect(onSheetClose).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Delete" })).toHaveFocus();
      expect(screen.getByRole("button", { name: "Sheet first" })).not.toHaveAttribute("inert");
      expect(screen.getByRole("main")).toHaveAttribute("inert");
      expect(document.body.style.overflow).toBe("hidden");

      await user.keyboard("{Escape}");
      expect(onSheetClose).toHaveBeenCalledOnce();
      expect(screen.getByRole("button", { name: "Open" })).toHaveFocus();
      expect(document.body.style.overflow).toBe("");
    });

    it("cleans up when the sheet and its confirm close together", async () => {
      const { user } = await openBoth();
      await user.click(screen.getByRole("button", { name: "Confirm and close" }));

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(screen.getByRole("main")).not.toHaveAttribute("inert");
      expect(document.body.style.overflow).toBe("");
      expect(screen.getByRole("button", { name: "Open" })).toHaveFocus();
    });
  });

  describe("letting go while still on screen", () => {
    function Leaving({ active }: { active: boolean }) {
      const { overlay, panel } = useModal(vi.fn(), undefined, active);
      return (
        <div ref={overlay}>
          <div ref={panel} tabIndex={-1} role="dialog" aria-label="Leaving" />
        </div>
      );
    }

    function Host() {
      const [open, setOpen] = useState(false);
      const [active, setActive] = useState(true);
      return (
        <>
          <main>
            <button
              type="button"
              onClick={() => {
                setOpen(true);
              }}
            >
              Open
            </button>
            <button
              type="button"
              onClick={() => {
                setActive((value) => !value);
              }}
            >
              Toggle
            </button>
          </main>
          {open ? <Leaving active={active} /> : null}
        </>
      );
    }

    it("hands back focus, the page and scrolling as soon as it is told to, not on unmount", async () => {
      const user = userEvent.setup();
      render(<Host />);
      await user.click(screen.getByRole("button", { name: "Open" }));
      expect(screen.getByRole("dialog", { name: "Leaving" })).toHaveFocus();
      expect(screen.getByRole("main")).toHaveAttribute("inert");

      // The toggle is behind the modal; press it the way an exit animation's
      // start would, without a pointer.
      fireEvent.click(screen.getByRole("button", { name: "Toggle", hidden: true }));
      expect(screen.getByRole("dialog", { name: "Leaving" })).toBeInTheDocument();
      expect(screen.getByRole("main")).not.toHaveAttribute("inert");
      expect(document.body.style.overflow).toBe("");
      expect(screen.getByRole("button", { name: "Open" })).toHaveFocus();
    });

    it("leaves focus on the page when a tap that focused nothing opened it, though it is still mounted (D-350-6)", () => {
      render(<Host />);
      fireEvent.click(screen.getByRole("button", { name: "Open" }));
      expect(screen.getByRole("dialog", { name: "Leaving" })).toHaveFocus();

      fireEvent.click(screen.getByRole("button", { name: "Toggle", hidden: true }));
      expect(screen.getByRole("dialog", { name: "Leaving" })).toBeInTheDocument();
      expect(document.body).toHaveFocus();
    });

    it("takes them back if it returns before it has gone", async () => {
      const user = userEvent.setup();
      render(<Host />);
      await user.click(screen.getByRole("button", { name: "Open" }));
      fireEvent.click(screen.getByRole("button", { name: "Toggle", hidden: true }));
      fireEvent.click(screen.getByRole("button", { name: "Toggle" }));

      expect(screen.getByRole("main")).toHaveAttribute("inert");
      expect(document.body.style.overflow).toBe("hidden");
      expect(screen.getByRole("dialog", { name: "Leaving" })).toHaveFocus();
    });
  });
});
