import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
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
  const gone = rows.placed("list", ids);

  async function done(id: string, at: number): Promise<void> {
    rows.notePress();
    setBusy(true);
    await new Promise<void>((resolve) => {
      held.answer = resolve;
    });
    rows.leave({ list: "list", id, at }, `Done ${id}.`);
    if (stays) rows.arrived();
    else setIds((current) => current.filter((other) => other !== id));
    setBusy(false);
  }

  return (
    <div>
      <button type="button">Elsewhere</button>
      <button
        type="button"
        onClick={() => {
          rows.clear();
        }}
      >
        Clear
      </button>
      <ul>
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
