import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LeftLine, withLeftLine } from "@/components/ui/left-line";
import { useLeftRow } from "@/lib/hooks/use-left-row";
import { focusDropped, pressByKey } from "../../../test/focus-dropped";

type Answer = () => void;

/* A list of two rows. Done is disabled while its change is out, and when the
   change is answered the row leaves, or stays with `stays`. */
function List({ stays = false, held }: { stays?: boolean; held: { answer: Answer } }) {
  const rows = useLeftRow();
  const [ids, setIds] = useState(["a", "b", "c"]);
  const [busy, setBusy] = useState(false);
  const [remounted, setRemounted] = useState(0);
  const gone = rows.placed("list", ids);

  async function done(id: string, at: number): Promise<void> {
    rows.notePress();
    setBusy(true);
    await new Promise<void>((resolve) => {
      held.answer = resolve;
    });
    rows.leave({ list: "list", id, at }, `Done ${id}.`);
    if (stays) rows.arrived(1, null);
    else setIds((current) => current.filter((other) => other !== id));
    setBusy(false);
  }

  return (
    <div>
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
      <ul key={remounted}>
        {withLeftLine(
          ids,
          gone,
          (id) => id,
          (id, at) => (
            <li>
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
    </div>
  );
}

function setup(props: { stays?: boolean } = {}) {
  const held = { answer: () => undefined };
  render(<List {...props} held={held} />);
  return held;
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
 * Where a row leaves with nothing noted (a tap on an iPhone), the page is
 * given back what the row took, so the next row stays under the thumb
 * (D-300-12).
 */
describe("useLeftRow keeping the screen still", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /* The rows' boxes by the text they hold; the sentence's `li` holds "Done". */
  function boxes(sizes: { row: [number, number]; line: [number, number] }) {
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const [top, bottom] = this.textContent.startsWith("Done") ? sizes.line : sizes.row;
      return { top, bottom, height: bottom - top } as DOMRect;
    });
    return scrollBy;
  }

  it("scrolls up by the height the row lost, less the sentence's, after a tap", async () => {
    const scrollBy = boxes({ row: [-300, -100], line: [-300, -250] });
    const held = setup();
    fireEvent.click(screen.getByRole("button", { name: "Done b" }));
    act(() => {
      held.answer();
    });
    await screen.findByRole("status");
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith(0, -150);
  });

  it("scrolls nothing after a press that noted a button, whose focus scrolls the sentence", async () => {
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
