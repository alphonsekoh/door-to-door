import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLayoutEffect, useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { usePressFocus } from "@/lib/hooks/use-press-focus";
import { nextFrame } from "../../../test/next-frame";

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
    giveBack(sentence, noScroll ? { scroll: false } : {});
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
        <p ref={sentence} tabIndex={-1}>
          Done.
        </p>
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

/* Pressed and disabled past a frame; then refused, and drawn: Go is enabled
   again as the refusal is said, which a second refusal does not change. */
async function refusedAfterADrop(press: () => Promise<void> | void, answer: Answer) {
  await press();
  expect(go()).toBeDisabled();
  await nextFrame();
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
  await nextFrame();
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

    it("scrolls nothing for such a press once the page or a panel has moved since it (#155)", async () => {
      const scrolled = vi
        .spyOn(Element.prototype, "scrollIntoView")
        .mockImplementation(() => undefined);
      const body = document.createElement("div");
      body.setAttribute("data-sheet-body", "");
      document.body.append(body);
      try {
        for (const moveOn of [
          () => {
            Object.defineProperty(window, "scrollY", { value: 300, configurable: true });
          },
          () => {
            body.scrollTop = 40;
          },
        ]) {
          const again = held();
          const { unmount } = render(<Attempt attempt={again.attempt} leaves />);
          const accept = await acceptedAfterADrop(() => {
            fireEvent.click(go());
          }, again.answer);
          moveOn();
          await accept();
          expect(scrolled).not.toHaveBeenCalled();
          unmount();
          Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
          body.scrollTop = 0;
        }
      } finally {
        body.remove();
        scrolled.mockRestore();
      }
    });

    it("still scrolls for such a press when a panel that was open at it has closed since", async () => {
      const scrolled = vi
        .spyOn(Element.prototype, "scrollIntoView")
        .mockImplementation(() => undefined);
      const body = document.createElement("div");
      body.setAttribute("data-sheet-body", "");
      document.body.append(body);
      body.scrollTop = 40;
      const { attempt, answer } = held();
      render(<Attempt attempt={attempt} leaves />);
      const accept = await acceptedAfterADrop(() => {
        fireEvent.click(go());
      }, answer);
      // A removed panel reads 0, which is not the member scrolling.
      body.scrollTop = 0;
      body.remove();
      await accept();
      expect(scrolled).toHaveBeenCalledTimes(1);
      scrolled.mockRestore();
    });

    it("still scrolls for such a press when the page moved by no more than a pixel or two", async () => {
      const scrolled = vi
        .spyOn(Element.prototype, "scrollIntoView")
        .mockImplementation(() => undefined);
      const { attempt, answer } = held();
      render(<Attempt attempt={attempt} leaves />);
      const accept = await acceptedAfterADrop(() => {
        fireEvent.click(go());
      }, answer);
      Object.defineProperty(window, "scrollY", { value: 2, configurable: true });
      await accept();
      expect(scrolled).toHaveBeenCalledTimes(1);
      Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
      scrolled.mockRestore();
    });

    it("gives nothing back for a press that was forgotten", async () => {
      const { attempt, answer } = held();
      const user = userEvent.setup();
      render(<Attempt attempt={attempt} />);

      const refuse = await refusedAfterADrop(() => user.click(go()), answer);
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
      await nextFrame();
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

    it("moves nothing when the fallback is not on the page", async () => {
      const { attempt, answer } = held();
      const user = userEvent.setup();
      render(<Attempt attempt={attempt} leaves noSentence />);

      await user.click(go());
      await nextFrame();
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
