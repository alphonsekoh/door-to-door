import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLayoutEffect, useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { SCROLL_TOGETHER, usePressFocus } from "@/lib/hooks/use-press-focus";
import { nextFrame } from "../../../test/next-frame";
import { focusDropped, pressByKey } from "../../../test/focus-dropped";

type Answer = (accepted: boolean) => void;

/* The shape of every place that uses it: Go is disabled while its attempt is
   out, and a refusal is said in an alert, which a layout effect of its own
   then brings into view. A second refusal says the same again. */
function Attempt({
  attempt,
  goes = false,
  leaves = false,
  stillDisabled = false,
  noSentence = false,
  noScroll = false,
  owed = false,
  together = false,
  onDrawn = () => undefined,
}: {
  attempt: () => Promise<boolean>;
  /* Go leaves the page while busy, and a new one comes back. */
  goes?: boolean;
  /* Go is replaced by a sentence once it is accepted, which takes focus. */
  leaves?: boolean;
  /* Go is disabled again once accepted, as when it is also offline. */
  stillDisabled?: boolean;
  /* The fallback is never drawn. */
  noSentence?: boolean;
  /* An end line takes focus where it is: the rows above it were just read. */
  noScroll?: boolean;
  /* The sentence takes focus after a press that noted no button (D-350-3). */
  owed?: boolean;
  /* The sentence is drawn in a wrapper that is scrolled to with it. */
  together?: boolean;
  onDrawn?: (focused: Element | null) => void;
}) {
  const { notePress, forget, giveBack } = usePressFocus();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const sentence = useRef<HTMLParagraphElement>(null);

  useLayoutEffect(() => {
    if (failed) onDrawn(document.activeElement);
  }, [failed, onDrawn]);

  async function go(): Promise<void> {
    notePress();
    setBusy(true);
    const answer = await attempt();
    setBusy(false);
    if (answer) setAccepted(true);
    else setFailed(true);
    giveBack(sentence, { ...(noScroll ? { scroll: false } : {}), ...(owed ? { owed: true } : {}) });
  }

  return (
    <div role="dialog" aria-label="Panel" tabIndex={-1}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void go();
        }}
      >
        <input aria-label="Unit" />
        {(goes && busy) || (leaves && accepted) ? null : (
          <button type="submit" disabled={busy || (stillDisabled && accepted)}>
            Go
          </button>
        )}
      </form>
      <button type="button">Elsewhere</button>
      <button type="button" onClick={forget}>
        Forget
      </button>
      <button
        type="button"
        onClick={() => {
          giveBack();
        }}
      >
        Refuse
      </button>
      {failed ? <p role="alert">Refused.</p> : null}
      {accepted && !noSentence ? (
        <div {...(together ? { [SCROLL_TOGETHER]: "", "data-testid": "together" } : {})}>
          <p ref={sentence} tabIndex={-1}>
            Done.
          </p>
        </div>
      ) : null}
    </div>
  );
}

/* An attempt the test answers by hand, once focus has had its frame to drop. */
function held(): { attempt: () => Promise<boolean>; answer: Answer } {
  let answer: Answer = () => undefined;
  return {
    attempt: () =>
      new Promise<boolean>((resolve) => {
        answer = resolve;
      }),
    answer: (accepted) => {
      answer(accepted);
    },
  };
}

const go = () => screen.getByRole("button", { name: "Go" });

let focused: MockInstance<HTMLElement["focus"]>;

beforeEach(() => {
  focused = vi.spyOn(HTMLElement.prototype, "focus");
});

afterEach(() => {
  focused.mockRestore();
});

/* Focus still on Go waits for it to drop; anywhere else, a frame. */
async function frameOrDrop() {
  if (document.activeElement === go()) await focusDropped();
  else await nextFrame();
}

/* Pressed and disabled past a frame; then refused, and drawn: Go is enabled
   again as the refusal is said, which a second refusal does not change. */
async function refusedAfterADrop(press: () => Promise<void> | void, answer: Answer) {
  await press();
  expect(go()).toBeDisabled();
  await frameOrDrop();
  return async () => {
    answer(false);
    await waitFor(() => {
      expect(go()).toBeEnabled();
    });
    expect(screen.getByRole("alert")).toBeInTheDocument();
  };
}

/* Pressed and disabled past a frame; then accepted, and drawn. */
async function acceptedAfterADrop(press: () => Promise<void> | void, answer: Answer) {
  await press();
  expect(go()).toBeDisabled();
  await frameOrDrop();
  return async () => {
    answer(true);
    await screen.findByText("Done.");
  };
}

describe("usePressFocus", () => {
  it("gives focus back to the pressed button the page took it from, without a scroll", async () => {
    const { attempt, answer } = held();
    const user = userEvent.setup();
    render(<Attempt attempt={attempt} />);
    const button = go();

    const refuse = await refusedAfterADrop(() => user.click(button), answer);
    // Disabled while the attempt is out, Go has lost focus to the page.
    expect(document.body).toHaveFocus();
    focused.mockClear();

    await refuse();
    expect(button).toHaveFocus();
    expect(focused.mock.contexts).toEqual([button]);
    expect(focused).toHaveBeenCalledWith({ preventScroll: true });
  });

  it("does it as the refusal is drawn, before the place's own effect brings it into view", async () => {
    const { attempt, answer } = held();
    const onDrawn = vi.fn();
    const user = userEvent.setup();
    render(<Attempt attempt={attempt} onDrawn={onDrawn} />);

    const refuse = await refusedAfterADrop(() => user.click(go()), answer);
    expect(document.body).toHaveFocus();
    await refuse();
    expect(onDrawn).toHaveBeenCalledExactlyOnceWith(go());
  });

  it("gives it back for a second refusal identical to the first", async () => {
    const { attempt, answer } = held();
    const user = userEvent.setup();
    render(<Attempt attempt={attempt} />);

    const first = await refusedAfterADrop(() => user.click(go()), answer);
    await first();
    expect(go()).toHaveFocus();

    const second = await refusedAfterADrop(() => user.click(go()), answer);
    expect(document.body).toHaveFocus();
    await second();
    expect(go()).toHaveFocus();
  });

  it("leaves focus in the field Go was pressed from", async () => {
    const { attempt, answer } = held();
    const user = userEvent.setup();
    render(<Attempt attempt={attempt} />);
    const unit = screen.getByLabelText("Unit");

    const refuse = await refusedAfterADrop(() => user.type(unit, "#05{Enter}"), answer);
    expect(unit).toHaveFocus();
    await refuse();
    expect(unit).toHaveFocus();
  });

  /* An iPhone tap focuses no button: on the page, or on a sheet's panel,
     which is inside the modal (D-90-2). */
  it.each([
    ["the page", () => document.body],
    ["a sheet's panel", () => screen.getByRole("dialog", { name: "Panel" })],
  ])("moves nothing after a press that focused no button, from %s", async (_where, start) => {
    const { attempt, answer } = held();
    render(<Attempt attempt={attempt} />);
    act(() => {
      start().focus();
    });

    const refuse = await refusedAfterADrop(() => {
      fireEvent.click(go());
    }, answer);
    expect(start()).toHaveFocus();
    focused.mockClear();

    await refuse();
    expect(start()).toHaveFocus();
    expect(focused).not.toHaveBeenCalled();
  });

  it("leaves focus where the member put it while the attempt was out", async () => {
    const { attempt, answer } = held();
    const user = userEvent.setup();
    render(<Attempt attempt={attempt} />);

    const refuse = await refusedAfterADrop(() => user.click(go()), answer);
    expect(document.body).toHaveFocus();
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
    await user.click(elsewhere);

    await refuse();
    expect(elsewhere).toHaveFocus();
  });

  it("gives nothing back for a refusal no press came before", () => {
    render(<Attempt attempt={() => Promise.resolve(false)} />);
    fireEvent.click(screen.getByRole("button", { name: "Refuse" }));
    expect(document.body).toHaveFocus();
    expect(focused).not.toHaveBeenCalled();
  });

  it("gives a press back once: a later refusal with no press of its own moves nothing", async () => {
    const { attempt, answer } = held();
    const user = userEvent.setup();
    render(<Attempt attempt={attempt} />);

    const refuse = await refusedAfterADrop(() => user.click(go()), answer);
    await refuse();
    expect(go()).toHaveFocus();

    act(() => {
      go().blur();
    });
    focused.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Refuse" }));
    expect(document.body).toHaveFocus();
    expect(focused).not.toHaveBeenCalled();
  });

  it("leaves focus on the page when the pressed button left it before the refusal", async () => {
    const { attempt, answer } = held();
    const user = userEvent.setup();
    render(<Attempt attempt={attempt} goes />);

    await user.click(go());
    expect(screen.queryByRole("button", { name: "Go" })).toBeNull();
    expect(document.body).toHaveFocus();

    answer(false);
    await screen.findByRole("alert");
    expect(document.body).toHaveFocus();
    expect(go()).not.toHaveFocus();
  });

  describe("after a press that was accepted (D-233-2)", () => {
    it("gives focus back to the pressed button, without a scroll", async () => {
      const { attempt, answer } = held();
      const user = userEvent.setup();
      render(<Attempt attempt={attempt} />);
      const button = go();

      const accept = await acceptedAfterADrop(() => user.click(button), answer);
      expect(document.body).toHaveFocus();
      focused.mockClear();

      await accept();
      await waitFor(() => {
        expect(go()).toBeEnabled();
      });
      expect(button).toHaveFocus();
      expect(focused.mock.contexts).toEqual([button]);
      expect(focused).toHaveBeenCalledWith({ preventScroll: true });
    });

    it("takes it to the fallback, then into view, where the button has gone", async () => {
      const { attempt, answer } = held();
      const user = userEvent.setup();
      const scrolled = vi
        .spyOn(Element.prototype, "scrollIntoView")
        .mockImplementation(() => undefined);
      render(<Attempt attempt={attempt} leaves />);

      const accept = await acceptedAfterADrop(() => user.click(go()), answer);
      focused.mockClear();
      await accept();

      const sentence = screen.getByText("Done.");
      expect(screen.queryByRole("button", { name: "Go" })).toBeNull();
      expect(sentence).toHaveFocus();
      expect(focused.mock.contexts).toEqual([sentence]);
      expect(focused).toHaveBeenCalledWith({ preventScroll: true });
      expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
      expect(scrolled.mock.contexts).toEqual([sentence]);
      scrolled.mockRestore();
    });

    it("scrolls the wrapper marked to go with the fallback, whether it took focus or not", async () => {
      const scrolled = vi
        .spyOn(Element.prototype, "scrollIntoView")
        .mockImplementation(() => undefined);
      const keyed = held();
      const user = userEvent.setup();
      const { unmount } = render(<Attempt attempt={keyed.attempt} leaves together />);
      const acceptKeyed = await acceptedAfterADrop(() => user.click(go()), keyed.answer);
      await acceptKeyed();
      expect(screen.getByText("Done.")).toHaveFocus();
      expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
      expect(scrolled.mock.contexts).toEqual([screen.getByTestId("together")]);
      unmount();
      scrolled.mockClear();

      const tapped = held();
      render(<Attempt attempt={tapped.attempt} leaves together />);
      const acceptTapped = await acceptedAfterADrop(() => {
        fireEvent.click(go());
      }, tapped.answer);
      await acceptTapped();
      expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "nearest", behavior: "instant" });
      expect(scrolled.mock.contexts).toEqual([screen.getByTestId("together")]);
      scrolled.mockRestore();
    });

    it("takes it to the fallback with no scroll when asked for none (D-300-8)", async () => {
      const { attempt, answer } = held();
      const user = userEvent.setup();
      const scrolled = vi
        .spyOn(Element.prototype, "scrollIntoView")
        .mockImplementation(() => undefined);
      render(<Attempt attempt={attempt} leaves noScroll />);

      const accept = await acceptedAfterADrop(() => user.click(go()), answer);
      focused.mockClear();
      await accept();

      const sentence = screen.getByText("Done.");
      expect(sentence).toHaveFocus();
      expect(focused).toHaveBeenCalledWith({ preventScroll: true });
      expect(scrolled).not.toHaveBeenCalled();

      scrolled.mockRestore();
    });

    it("brings the fallback into view, with no focus, after a press that noted no button", async () => {
      const { attempt, answer } = held();
      const scrolled = vi
        .spyOn(Element.prototype, "scrollIntoView")
        .mockImplementation(() => undefined);
      render(<Attempt attempt={attempt} leaves />);

      const accept = await acceptedAfterADrop(() => {
        fireEvent.click(go());
      }, answer);
      focused.mockClear();
      await accept();

      const sentence = screen.getByText("Done.");
      expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "nearest", behavior: "instant" });
      expect(scrolled.mock.contexts).toEqual([sentence]);
      expect(sentence).not.toHaveFocus();
      expect(focused).not.toHaveBeenCalled();
      scrolled.mockRestore();
    });

    it("scrolls nothing for such a press when asked for no scroll, or once the member has moved focus", async () => {
      const scrolled = vi
        .spyOn(Element.prototype, "scrollIntoView")
        .mockImplementation(() => undefined);
      const first = held();
      const { unmount } = render(<Attempt attempt={first.attempt} leaves noScroll />);
      const acceptFirst = await acceptedAfterADrop(() => {
        fireEvent.click(go());
      }, first.answer);
      await acceptFirst();
      expect(scrolled).not.toHaveBeenCalled();
      unmount();

      const second = held();
      const user = userEvent.setup();
      render(<Attempt attempt={second.attempt} leaves />);
      const acceptSecond = await acceptedAfterADrop(() => {
        fireEvent.click(go());
      }, second.answer);
      await user.click(screen.getByRole("button", { name: "Elsewhere" }));
      await acceptSecond();
      expect(scrolled).not.toHaveBeenCalled();
      scrolled.mockRestore();
    });

    describe("the member's scrolling, and not the page's position (#155, #300)", () => {
      /* A press whose answer lands after `during` has run. */
      async function scrolledDuring(during: () => void): Promise<number> {
        const scrolled = vi
          .spyOn(Element.prototype, "scrollIntoView")
          .mockImplementation(() => undefined);
        const { attempt, answer } = held();
        const { unmount } = render(<Attempt attempt={attempt} leaves />);
        const accept = await acceptedAfterADrop(() => {
          fireEvent.click(go());
        }, answer);
        during();
        await accept();
        const calls = scrolled.mock.calls.length;
        scrolled.mockRestore();
        unmount();
        return calls;
      }

      it.each([
        ["a wheel", () => fireEvent.wheel(document.body)],
        ["a touch moving, with no start noted", () => fireEvent.touchMove(document.body)],
        [
          "a touch moving over 10px from where it started",
          () => {
            fireEvent.touchStart(document.body, { touches: [{ clientX: 100, clientY: 100 }] });
            fireEvent.touchMove(document.body, { touches: [{ clientX: 100, clientY: 111 }] });
          },
        ],
        [
          "a touch moving that has no point, after one that started",
          () => {
            fireEvent.touchStart(document.body, { touches: [{ clientX: 100, clientY: 100 }] });
            fireEvent.touchMove(document.body);
          },
        ],
        [
          "a touch moving after a start that had no point",
          () => {
            fireEvent.touchStart(document.body);
            fireEvent.touchMove(document.body, { touches: [{ clientX: 100, clientY: 100 }] });
          },
        ],
        ["Page Down", () => fireEvent.keyDown(document.body, { key: "PageDown" })],
        ["Page Up", () => fireEvent.keyDown(document.body, { key: "PageUp" })],
        [
          "a key with no element for a target",
          () => fireEvent.keyDown(document, { key: "PageDown" }),
        ],
        ["Home", () => fireEvent.keyDown(document.body, { key: "Home" })],
        ["End", () => fireEvent.keyDown(document.body, { key: "End" })],
        ["Space", () => fireEvent.keyDown(document.body, { key: " " })],
        ["an arrow", () => fireEvent.keyDown(document.body, { key: "ArrowDown" })],
        ["a drag on the page's scrollbar", () => fireEvent.pointerDown(document.documentElement)],
      ])("scrolls nothing once the member has made %s", async (_name, move) => {
        expect(await scrolledDuring(move)).toBe(0);
      });

      it("still scrolls when the browser moved the page or a panel and the member did not", async () => {
        const body = document.createElement("div");
        body.setAttribute("data-sheet-body", "");
        document.body.append(body);
        try {
          const calls = await scrolledDuring(() => {
            Object.defineProperty(window, "scrollY", { value: 600, configurable: true });
            body.scrollTop = 40;
          });
          expect(calls).toBe(1);
        } finally {
          Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
          body.remove();
        }
      });

      it("does not count a key that edits or presses, a pointer on something else, or any other key", async () => {
        const input = document.createElement("input");
        const area = document.createElement("textarea");
        const select = document.createElement("select");
        const editable = document.createElement("div");
        Object.defineProperty(editable, "isContentEditable", { value: true });
        const button = document.createElement("button");
        const link = document.createElement("a");
        document.body.append(input, area, select, editable, button, link);
        try {
          const calls = await scrolledDuring(() => {
            fireEvent.keyDown(input, { key: "ArrowDown" });
            fireEvent.keyDown(area, { key: "ArrowUp" });
            fireEvent.keyDown(select, { key: "ArrowDown" });
            fireEvent.keyDown(editable, { key: "ArrowDown" });
            fireEvent.keyDown(button, { key: " " });
            fireEvent.keyDown(document.body, { key: "a" });
            fireEvent.pointerDown(document.body);
          });
          expect(calls).toBe(1);
        } finally {
          input.remove();
          area.remove();
          select.remove();
          editable.remove();
          button.remove();
          link.remove();
        }
      });

      it("does not count a tap's jitter of 10px or less from where the touch started", async () => {
        const calls = await scrolledDuring(() => {
          fireEvent.touchStart(document.body, { touches: [{ clientX: 100, clientY: 100 }] });
          fireEvent.touchMove(document.body, { touches: [{ clientX: 106, clientY: 108 }] });
          fireEvent.touchMove(document.body, { touches: [{ clientX: 100, clientY: 110 }] });
        });
        expect(calls).toBe(1);
      });

      it("counts Space on a link, which scrolls the page and does not follow it", async () => {
        const link = document.createElement("a");
        document.body.append(link);
        try {
          expect(await scrolledDuring(() => fireEvent.keyDown(link, { key: " " }))).toBe(0);
        } finally {
          link.remove();
        }
      });

      it("counts a scroll key aimed at a button, which is not a press of it", async () => {
        const button = document.createElement("button");
        document.body.append(button);
        try {
          expect(await scrolledDuring(() => fireEvent.keyDown(button, { key: "End" }))).toBe(0);
        } finally {
          button.remove();
        }
      });

      it("forgets a scroll made before the next press", async () => {
        expect(await scrolledDuring(() => fireEvent.wheel(document.body))).toBe(0);
        expect(await scrolledDuring(() => undefined)).toBe(1);
      });

      describe("listening only while a press is out", () => {
        const kinds = ["wheel", "touchstart", "touchmove", "keydown", "pointerdown"];
        const listened = (spy: MockInstance) =>
          spy.mock.calls.filter(([type]) => kinds.includes(String(type)));

        it("adds the five listeners at the press, passive and capturing, and removes them on the outcome", async () => {
          const add = vi.spyOn(document, "addEventListener");
          const remove = vi.spyOn(document, "removeEventListener");
          try {
            const { attempt, answer } = held();
            render(<Attempt attempt={attempt} leaves />);
            const accept = await acceptedAfterADrop(() => {
              fireEvent.click(go());
            }, answer);
            expect(listened(add)).toHaveLength(5);
            expect(
              listened(add).every(
                ([, , o]) => JSON.stringify(o) === '{"passive":true,"capture":true}',
              ),
            ).toBe(true);
            expect(listened(remove)).toHaveLength(0);
            await accept();
            // Still mounted: it was the outcome that ended the watch.
            expect(listened(remove)).toHaveLength(5);
          } finally {
            add.mockRestore();
            remove.mockRestore();
          }
        });

        it("removes them when the press is forgotten and on unmount", async () => {
          const remove = vi.spyOn(document, "removeEventListener");
          try {
            const first = held();
            const { unmount } = render(<Attempt attempt={first.attempt} />);
            fireEvent.click(go());
            fireEvent.click(screen.getByRole("button", { name: "Forget" }));
            expect(listened(remove)).toHaveLength(5);
            remove.mockClear();
            first.answer(false);
            await screen.findByRole("alert");
            // Nothing is watched, so nothing is left to remove.
            expect(listened(remove)).toHaveLength(0);
            fireEvent.click(go());
            unmount();
            expect(listened(remove)).toHaveLength(5);
            first.answer(false);
          } finally {
            remove.mockRestore();
          }
        });
      });
    });

    it("gives nothing back for a press that was forgotten", async () => {
      const { attempt, answer } = held();
      const user = userEvent.setup();
      render(<Attempt attempt={attempt} />);

      const refuse = await refusedAfterADrop(() => pressByKey(user, go()), answer);
      fireEvent.click(screen.getByRole("button", { name: "Forget" }));
      focused.mockClear();
      await refuse();
      expect(document.body).toHaveFocus();
      expect(focused).not.toHaveBeenCalled();
    });

    it("leaves the fallback alone while the button is there to take it", async () => {
      const { attempt, answer } = held();
      const user = userEvent.setup();
      const scrolled = vi
        .spyOn(Element.prototype, "scrollIntoView")
        .mockImplementation(() => undefined);
      render(<Attempt attempt={attempt} />);

      const accept = await acceptedAfterADrop(() => user.click(go()), answer);
      await accept();

      expect(screen.getByText("Done.")).not.toHaveFocus();
      expect(go()).toHaveFocus();
      expect(scrolled).not.toHaveBeenCalled();
      scrolled.mockRestore();
    });

    it("moves nothing while the button is still disabled", async () => {
      const { attempt, answer } = held();
      const user = userEvent.setup();
      render(<Attempt attempt={attempt} stillDisabled noSentence />);

      await user.click(go());
      await focusDropped();
      focused.mockClear();
      await act(async () => {
        answer(true);
        await nextFrame();
      });
      expect(go()).toBeDisabled();
      expect(document.body).toHaveFocus();
      expect(focused).not.toHaveBeenCalled();
    });

    it("takes the fallback instead while the button is still disabled", async () => {
      const { attempt, answer } = held();
      const user = userEvent.setup();
      render(<Attempt attempt={attempt} stillDisabled />);

      const accept = await acceptedAfterADrop(() => user.click(go()), answer);
      await accept();
      expect(go()).toBeDisabled();
      expect(screen.getByText("Done.")).toHaveFocus();
    });

    it("leaves focus where the member put it while the attempt was out", async () => {
      const { attempt, answer } = held();
      const user = userEvent.setup();
      render(<Attempt attempt={attempt} leaves />);

      const accept = await acceptedAfterADrop(() => user.click(go()), answer);
      const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
      await user.click(elsewhere);

      await accept();
      expect(elsewhere).toHaveFocus();
    });

    it("moves nothing after a press that focused no button, from the page", async () => {
      const { attempt, answer } = held();
      render(<Attempt attempt={attempt} leaves />);

      const accept = await acceptedAfterADrop(() => {
        fireEvent.click(go());
      }, answer);
      focused.mockClear();
      await accept();
      expect(document.body).toHaveFocus();
      expect(focused).not.toHaveBeenCalled();
    });

    describe("a fallback that is owed, after a press that noted no button (D-350-3)", () => {
      function scrolling() {
        return vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);
      }

      /* A tap, answered with the focus where `at` puts it, and the sentence drawn. */
      async function owedAfterATap(at: () => void, props: { noScroll?: boolean } = {}) {
        const { attempt, answer } = held();
        render(<Attempt attempt={attempt} leaves owed {...props} />);
        const accept = await acceptedAfterADrop(() => {
          fireEvent.click(go());
        }, answer);
        at();
        focused.mockClear();
        await accept();
        return screen.getByText("Done.");
      }

      function focusCallsOn(element: Element) {
        return focused.mock.calls.filter((_, index) => focused.mock.contexts[index] === element);
      }

      it("takes focus from the page without a scroll of its own, and scrolls as it would unowed", async () => {
        const scrolled = scrolling();
        const sentence = await owedAfterATap(() => undefined);
        expect(sentence).toHaveFocus();
        expect(focusCallsOn(sentence)).toEqual([[{ preventScroll: true }]]);
        expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "nearest", behavior: "instant" });
        scrolled.mockRestore();
      });

      it("takes focus, and scrolls nothing, after the member's wheel", async () => {
        const scrolled = scrolling();
        const sentence = await owedAfterATap(() => fireEvent.wheel(document.body));
        expect(sentence).toHaveFocus();
        expect(scrolled).not.toHaveBeenCalled();
        scrolled.mockRestore();
      });

      it("takes focus, and scrolls nothing, when asked for no scroll", async () => {
        const scrolled = scrolling();
        const sentence = await owedAfterATap(() => undefined, { noScroll: true });
        expect(sentence).toHaveFocus();
        expect(scrolled).not.toHaveBeenCalled();
        scrolled.mockRestore();
      });

      it("takes focus from the element that holds it, the panel a tap focused, with no scroll", async () => {
        const scrolled = scrolling();
        const sentence = await owedAfterATap(() => {
          screen.getByRole("dialog", { name: "Panel" }).focus();
        });
        expect(sentence).toHaveFocus();
        expect(focusCallsOn(sentence)).toEqual([[{ preventScroll: true }]]);
        expect(scrolled).not.toHaveBeenCalled();
        scrolled.mockRestore();
      });

      it.each([
        ["a field", () => screen.getByLabelText("Unit")],
        ["another button", () => screen.getByRole("button", { name: "Elsewhere" })],
      ])("leaves focus on %s the member went to", async (_, target) => {
        const scrolled = scrolling();
        const sentence = await owedAfterATap(() => {
          target().focus();
        });
        expect(sentence).not.toHaveFocus();
        expect(target()).toHaveFocus();
        expect(focusCallsOn(sentence)).toEqual([]);
        expect(scrolled).not.toHaveBeenCalled();
        scrolled.mockRestore();
      });

      it("moves nothing, and throws nothing, when the fallback is not drawn", async () => {
        const { attempt, answer } = held();
        render(<Attempt attempt={attempt} leaves owed noSentence />);
        await acceptedAfterADrop(() => {
          fireEvent.click(go());
        }, answer);
        focused.mockClear();
        answer(true);
        await waitFor(() => {
          expect(screen.queryByRole("button", { name: "Go" })).toBeNull();
        });
        expect(document.body).toHaveFocus();
        expect(focused).not.toHaveBeenCalled();
      });
    });

    it("moves nothing when the fallback is not on the page", async () => {
      const { attempt, answer } = held();
      const user = userEvent.setup();
      render(<Attempt attempt={attempt} leaves noSentence />);

      await user.click(go());
      await focusDropped();
      focused.mockClear();
      answer(true);
      await waitFor(() => {
        expect(screen.queryByRole("button", { name: "Go" })).toBeNull();
      });
      expect(document.body).toHaveFocus();
      expect(focused).not.toHaveBeenCalled();
    });
  });
});
