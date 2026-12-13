import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LINE_HEIGHT, linesPushDown } from "../../../test/lines-push-down";
import userEvent from "@testing-library/user-event";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  onTestFinished,
  vi,
} from "vitest";
import { SessionHouseholds } from "@/components/sessions/session-households";
import type {
  FollowUp,
  OutingSession,
  SessionBlock,
  SessionHousehold,
  SessionStatus,
} from "@/generated/types.gen";
import { ApiRequestError } from "@/lib/api-client";
import type * as ApiClientModule from "@/lib/api-client";
import { methodOf } from "../../../test/at";
import { focusDropped, pressByKey } from "../../../test/focus-dropped";
import { listedPage as listedHouseholds } from "../../../test/listed-page";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof ApiClientModule>("@/lib/api-client");
  return { ...actual, apiFetch };
});

const AT = "2026-10-20T08:00:00.000Z";
/* Picked the day before AT, so a note resolved at AT was resolved since. */
const PICKED = "2026-10-19T08:00:00.000Z";

function session(status: SessionStatus = "active"): OutingSession {
  return {
    id: "s1",
    title: "Saturday revisits",
    kind: "follow_up",
    status,
    startedAt: status === "draft" ? null : AT,
    endedAt: status === "ended" ? AT : null,
    createdBy: { id: "a1", name: "Admin", image: null },
    createdAt: AT,
  };
}

function note(householdId: string, over: Partial<FollowUp> = {}): FollowUp {
  return {
    id: `n-${householdId}`,
    householdId,
    blockId: "b1",
    blockName: "123",
    unitNumber: `#${householdId}`,
    visitId: null,
    status: "listed",
    author: { id: "a1", name: "Admin", image: null },
    note: `Visit ${householdId}`,
    dueDate: null,
    doneAt: null,
    doneBy: null,
    listedAt: null,
    listedBy: null,
    deletedAt: null,
    deletedBy: null,
    deleteReason: null,
    waitingSuggestionBy: null,
    createdAt: AT,
    ...over,
  };
}

function pick(
  id: string,
  blockName: string,
  over: Partial<SessionHousehold> = {},
): SessionHousehold {
  return {
    household: {
      id,
      blockId: `b${blockName}`,
      unitNumber: `#${id}`,
      name: id === "h1" ? "Mr Tan" : null,
      contact: null,
      religion: null,
      createdAt: AT,
      updatedAt: AT,
    },
    block: {
      id: `b${blockName}`,
      name: blockName,
      street: "Test Ave",
      postalCode: null,
      createdAt: AT,
    },
    addedAt: PICKED,
    notes: [note(id)],
    onList: true,
    visitedInSession: false,
    ...over,
  };
}

const PICKS = [pick("h1", "123"), pick("h2", "123"), pick("h3", "125")];

const listedPage = (notes: FollowUp[]) => listedHouseholds(notes);

/* The picks, the follow-up list for the add sheet, and the two writes. */
function server({
  picks = () => Promise.resolve({ data: PICKS }),
  listed = () => Promise.resolve(listedPage([note("h1"), note("h4", { blockName: "130" })])),
  add = () => Promise.resolve({ data: PICKS }),
  remove = () => Promise.resolve(undefined),
}: {
  picks?: () => Promise<unknown>;
  listed?: () => Promise<unknown>;
  add?: () => Promise<unknown>;
  remove?: () => Promise<unknown>;
} = {}) {
  apiFetch.mockImplementation((path: string, init?: { method?: string }) => {
    if (init?.method === "DELETE") return remove();
    if (init?.method === "POST") return add();
    if (path.startsWith("/households/listed")) return listed();
    return picks();
  });
}

/* A session block as the detail screen reads it, with this session's visits in it. */
const sessionBlock = (name: string, visitCount: number): SessionBlock => ({
  block: { id: `b${name}`, name, street: "Test Ave", postalCode: null, createdAt: AT },
  visitCount,
  householdCount: visitCount,
  activeMembers: [],
});

const mount = (
  status: SessionStatus = "active",
  onChanged = vi.fn(() => Promise.resolve()),
  blocks: SessionBlock[] = [],
) => {
  const onCounted = vi.fn();
  const view = render(
    <SessionHouseholds
      session={session(status)}
      blocks={blocks}
      tick={0}
      onChanged={onChanged}
      onCounted={onCounted}
    />,
  );
  return { ...view, onChanged, onCounted };
};

const reads = () =>
  apiFetch.mock.calls.filter(
    ([path, init]) => path === "/sessions/s1/households" && init === undefined,
  ).length;

beforeEach(() => {
  vi.clearAllMocks();
  server();
});

describe("the households a follow-up session goes back to", () => {
  it("counts them and groups them by block, each linking to its household", async () => {
    mount();
    expect(
      await screen.findByRole("heading", { name: "Households to revisit (3)" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Blk 123")).toBeVisible();
    expect(screen.getByText("Blk 125")).toBeVisible();
    const first = screen.getByRole("link", { name: /#h1/ });
    expect(first).toHaveAttribute("href", "/households/h1");
    expect(first).toHaveTextContent("Mr Tan");
    expect(screen.getByRole("link", { name: /#h2/ })).toHaveTextContent("Name not known");
  });

  it("says what each visit is for, unless it is off the follow-up list", async () => {
    server({
      picks: () =>
        Promise.resolve({
          data: [
            pick("h1", "123"),
            pick("h2", "123", {
              notes: [note("h2", { doneAt: "2026-03-28T10:00:00.000Z" })],
              onList: false,
            }),
          ],
        }),
    });
    mount();
    expect(await screen.findByRole("link", { name: /#h1/ })).toHaveTextContent("Visit h1");
    expect(screen.getByRole("link", { name: /#h2/ })).not.toHaveTextContent("Visit h2");
  });

  it("names the note the household was picked for once it is done, not one done long before", async () => {
    // Oldest first, as the server once sent them: March's note was resolved
    // long before the pick, so it is never what the row names.
    server({
      picks: () =>
        Promise.resolve({
          data: [
            pick("h1", "123", {
              notes: [
                note("h1", {
                  id: "march",
                  note: "Asked about the March event",
                  doneAt: "2026-03-28T10:00:00.000Z",
                }),
                note("h1", {
                  id: "pamphlet",
                  note: "Bring the Chinese pamphlet",
                  doneAt: "2026-10-21T10:00:00.000Z",
                }),
              ],
            }),
            pick("h2", "123"),
          ],
        }),
    });
    mount();
    const row = await screen.findByRole("link", { name: /#h1/ });
    expect(row).toHaveTextContent("Bring the Chinese pamphlet");
    expect(row).toHaveTextContent("Done");
    expect(row).not.toHaveTextContent("Asked about the March event");
    expect(row).not.toHaveTextContent(/Already done|Done before it started/);
  });

  it("says where each stands", async () => {
    server({
      picks: () =>
        Promise.resolve({
          data: [
            pick("h1", "123", { visitedInSession: true }),
            pick("h2", "123", { notes: [note("h2", { doneAt: AT })] }),
            pick("h3", "123", { notes: [note("h3", { doneAt: AT })], onList: false }),
            pick("h4", "123", { notes: [], onList: false }),
            pick("h5", "123"),
          ],
        }),
    });
    mount();
    const row = async (id: string) =>
      (await screen.findByRole("link", { name: new RegExp(`#${id}`) })).closest("li");
    expect(await row("h1")).toHaveTextContent("Visited");
    expect(await row("h2")).toHaveTextContent("Done");
    expect(await row("h3")).toHaveTextContent("Done before it started");
    const off = await row("h4");
    expect(off).toHaveTextContent("Off the follow-up list");
    expect(off).toHaveTextContent("Members don't see it.");
    expect(await row("h5")).not.toHaveTextContent(/Visited|Done|Off the/);
  });

  it("calls a pick whose owed note was taken off the list off it, whatever was done before", async () => {
    // Its note from March was resolved long before the pick; the owed one was removed.
    server({
      picks: () =>
        Promise.resolve({
          data: [
            pick("h1", "123", {
              notes: [note("h1", { doneAt: "2026-03-28T10:00:00.000Z" })],
              onList: false,
              visitedInSession: true,
            }),
            pick("h2", "123"),
          ],
        }),
    });
    mount();
    const row = (await screen.findByRole("link", { name: /#h1/ })).closest("li");
    expect(row).toHaveTextContent("Off the follow-up list");
    expect(row).toHaveTextContent("Members don't see it.");
    expect(row).not.toHaveTextContent("Done before it started");
  });

  it("never names a note done in the session before the household was added to it", async () => {
    // Started at AT. Note A was done that noon; the door was added the next
    // day for another note, which an admin then took off the follow-up list.
    server({
      picks: () =>
        Promise.resolve({
          data: [
            pick("h1", "123", {
              addedAt: "2026-10-21T09:00:00.000Z",
              notes: [note("h1", { note: "Note A", doneAt: "2026-10-20T12:00:00.000Z" })],
              onList: false,
            }),
            pick("h2", "123"),
          ],
        }),
    });
    mount();
    const row = (await screen.findByRole("link", { name: /#h1/ })).closest("li");
    expect(row).toHaveTextContent("Off the follow-up list");
    expect(row).not.toHaveTextContent("Note A");
    expect(row).not.toHaveTextContent(/Done/);
  });

  it("says how many members see, and tells the page after every read", async () => {
    server({
      picks: () =>
        Promise.resolve({
          data: [
            pick("h1", "123"),
            pick("h2", "123", { notes: [], onList: false }),
            pick("h3", "125", { notes: [note("h3", { doneAt: AT })], onList: false }),
          ],
        }),
    });
    const { onCounted } = mount();
    expect(await screen.findByText("Members see 1 of these.")).toBeVisible();
    expect(onCounted).toHaveBeenLastCalledWith(1);
  });

  it("says nothing more while members see every pick", async () => {
    const { onCounted } = mount();
    await screen.findByRole("heading", { name: "Households to revisit (3)" });
    expect(screen.queryByText(/^Members (see|will see|would see)/)).toBeNull();
    expect(onCounted).toHaveBeenLastCalledWith(3);
  });

  it("calls a note resolved before a draft starts already done", async () => {
    server({
      picks: () =>
        Promise.resolve({
          data: [
            pick("h1", "123", { notes: [note("h1", { doneAt: AT })], onList: false }),
            pick("h2", "123"),
          ],
        }),
    });
    mount("draft");
    expect((await screen.findByRole("link", { name: /#h1/ })).closest("li")).toHaveTextContent(
      "Already done",
    );
  });

  it("re-reads with the screen's poll", async () => {
    const { rerender } = mount();
    await screen.findByRole("heading", { name: "Households to revisit (3)" });
    rerender(
      <SessionHouseholds
        session={session()}
        blocks={[]}
        tick={1}
        onChanged={vi.fn()}
        onCounted={vi.fn()}
      />,
    );
    await waitFor(() => {
      expect(reads()).toBe(2);
    });
  });

  it("keeps a failed read inside the list, with a way to try again", async () => {
    let fail = true;
    server({
      picks: () =>
        fail ? Promise.reject(new TypeError("offline")) : Promise.resolve({ data: PICKS }),
    });
    mount();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not load this session's households.",
    );
    expect(screen.queryByRole("button", { name: "Add households" })).toBeNull();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("heading", { name: "Households to revisit (3)" }),
    ).toBeInTheDocument();
  });
});

describe("taking a household out", () => {
  it("asks first, then takes it out of the session only, and re-reads the blocks", async () => {
    let removed = false;
    server({
      picks: () =>
        Promise.resolve({
          data: removed ? PICKS.filter((one) => one.household.id !== "h2") : PICKS,
        }),
      remove: () => {
        removed = true;
        return Promise.resolve(undefined);
      },
    });
    const { onChanged } = mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "Remove Blk 123 · #h2 from this session" }),
    );
    const dialog = within(
      screen.getByRole("alertdialog", { name: "Remove #h2 from this session?" }),
    );
    expect(
      dialog.getByText(
        "It stays on the follow-up list for a later session. Members will stop seeing it in this one.",
      ),
    ).toBeVisible();
    fireEvent.click(dialog.getByRole("button", { name: "Remove from session" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Removed from this session. It is still on the follow-up list.",
    );
    expect(apiFetch).toHaveBeenCalledWith("/sessions/s1/households/h2", { method: "DELETE" });
    expect(onChanged).toHaveBeenCalled();
    await waitFor(() => {
      expect(reads()).toBe(2);
    });
  });

  it("sends one request on a double tap", async () => {
    let finish: (value: unknown) => void = () => undefined;
    server({
      remove: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    });
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "Remove Blk 123 · #h2 from this session" }),
    );
    const confirm = screen.getByRole("button", { name: "Remove from session" });
    act(() => {
      fireEvent.click(confirm);
      fireEvent.click(confirm);
    });
    finish(undefined);
    await waitFor(() => {
      expect(reads()).toBe(2);
    });
    const deletes = apiFetch.mock.calls.filter(
      ([, init]) => (init as { method?: string } | undefined)?.method === "DELETE",
    );
    expect(deletes).toHaveLength(1);
  });

  it("keeps it on Keep it, with nothing sent", async () => {
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "Remove Blk 123 · #h2 from this session" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(apiFetch).not.toHaveBeenCalledWith(expect.anything(), { method: "DELETE" });
  });

  it("says why the server kept it", async () => {
    server({
      remove: () =>
        Promise.reject(
          new ApiRequestError(409, {
            error: {
              code: "block_in_use",
              message:
                "Its block has visits recorded in this session, so this household stays in the session.",
            },
          }),
        ),
    });
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "Remove Blk 125 · #h3 from this session" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove from session" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Its block has visits recorded in this session, so this household stays in the session.",
    );
  });

  it("says so plainly when it could not be reached", async () => {
    server({ remove: () => Promise.reject(new TypeError("Failed to fetch")) });
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "Remove Blk 125 · #h3 from this session" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove from session" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not remove that household.");
  });

  /* Disabled while it removes, the confirm's button loses focus to the page
     (#221). Held until it has, as a real refusal is (D-208-6). */
  it("ends on the row's Remove after its confirm is refused, once the dialog has gone", async () => {
    let refuse: (reason: unknown) => void = () => undefined;
    server({
      remove: () =>
        new Promise((_, reject) => {
          refuse = reject;
        }),
    });
    const user = userEvent.setup();
    mount();
    const button = await screen.findByRole("button", {
      name: "Remove Blk 125 · #h3 from this session",
    });
    await pressByKey(user, button);
    const dialog = screen.getByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Remove from session" }));
    await within(dialog).findByRole("button", { name: "Working…" });
    await focusDropped();

    refuse(new TypeError("Failed to fetch"));
    await screen.findByRole("alert");
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(button).toHaveFocus();
  });

  it("is not offered for a household visited in this session, and says why", async () => {
    server({
      picks: () =>
        Promise.resolve({
          data: [pick("h1", "123", { visitedInSession: true }), pick("h2", "123")],
        }),
    });
    mount();
    const row = (await screen.findByRole("link", { name: /#h1/ })).closest("li");
    if (row === null) throw new Error("expected a row");
    expect(within(row).queryByRole("button")).toBeNull();
    expect(row).toHaveTextContent("Visited in this session, so it stays.");
  });

  it("is not offered for the last pick in a block holding this session's visits", async () => {
    // An admin recorded off the list in Blk 125, at a door nobody picked.
    mount(
      "active",
      vi.fn(() => Promise.resolve()),
      [sessionBlock("123", 0), sessionBlock("125", 1)],
    );
    const row = (await screen.findByRole("link", { name: /#h3/ })).closest("li");
    if (row === null) throw new Error("expected a row");
    expect(within(row).queryByRole("button")).toBeNull();
    expect(row).toHaveTextContent("Its block has visits recorded in this session, so it stays.");
    // Blk 123 keeps another pick, so either of its two may go.
    expect(
      screen.getByRole("button", { name: "Remove Blk 123 · #h1 from this session" }),
    ).toBeVisible();
  });

  it("is not offered for the last household, and says why", async () => {
    server({ picks: () => Promise.resolve({ data: [pick("h1", "123")] }) });
    mount("draft");
    await screen.findByRole("heading", { name: "Households to revisit (1)" });
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
    expect(
      screen.getByText(
        "A follow-up session needs at least one household, so the last one can't be removed.",
      ),
    ).toBeVisible();
  });
});

describe("an ended follow-up session", () => {
  it("keeps its record: no adding, no taking out", async () => {
    mount("ended");
    await screen.findByRole("heading", { name: "Households to revisit (3)" });
    expect(
      screen.getByText(
        "This session has ended. These are the households it was set up to revisit, as they stand today.",
      ),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Add households" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
    expect(screen.queryByText(/so it stays|can't be removed/)).toBeNull();
  });
});

function scrolledTo(y: number) {
  Object.defineProperty(window, "scrollY", { value: y, configurable: true, writable: true });
}

/* A household that leaves after Remove is replaced, where it was, by a
   sentence that takes focus (#300). The notice for Add households stays above
   the list. */
describe("a household that leaves the session (#300)", () => {
  /* The remove is answered by hand; the picks read after it come from `after`. */
  function serveRemove(after: SessionHousehold[]) {
    const answer = { go: (): void => undefined };
    let removed = false;
    server({
      picks: () => Promise.resolve({ data: removed ? after : PICKS }),
      remove: () =>
        new Promise((resolve) => {
          answer.go = () => {
            removed = true;
            resolve(undefined);
          };
        }),
    });
    return answer;
  }

  const removeButton = (door: string) =>
    screen.findByRole("button", { name: `Remove ${door} from this session` });
  const confirmRemove = (user: ReturnType<typeof userEvent.setup>) =>
    user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove from session" }),
    );
  const SAID = "Removed from this session. It is still on the follow-up list.";

  it("ends on its sentence among its block's rows, after the confirm gave focus back", async () => {
    const user = userEvent.setup();
    const answer = serveRemove([pick("h1", "123"), pick("h3", "125")]);
    mount();
    const opener = await removeButton("Blk 123 · #h2");
    await pressByKey(user, opener);
    await confirmRemove(user);
    await focusDropped();

    answer.go();
    const line = await screen.findByText(SAID);
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    expect(line).toHaveAttribute("role", "status");
    expect(line.closest("li")?.previousElementSibling).toHaveTextContent("#h1");
    expect(line.closest("li")?.nextElementSibling).toBeNull();
    // Said in the list, not as a notice above it.
    expect(line.closest("ul")).not.toBeNull();

    await user.keyboard("{Enter}");
    expect(apiFetch.mock.calls.filter((call) => methodOf(call) === "DELETE")).toHaveLength(1);
  });

  it("gives focus to the sentence when a poll removed the row while the confirm was open", async () => {
    const user = userEvent.setup();
    const without = [pick("h1", "123"), pick("h3", "125")];
    let polled = false;
    server({ picks: () => Promise.resolve({ data: polled ? without : PICKS }) });
    const view = mount();
    await pressByKey(user, await removeButton("Blk 123 · #h2"));
    expect(screen.getByRole("alertdialog")).toBeVisible();

    polled = true;
    view.rerender(
      <SessionHouseholds
        session={session("active")}
        blocks={[]}
        tick={1}
        onChanged={view.onChanged}
        onCounted={view.onCounted}
      />,
    );
    await waitFor(() => {
      expect(screen.queryByText("#h2")).not.toBeInTheDocument();
    });
    await confirmRemove(user);

    const line = await screen.findByText(SAID);
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
  });

  it("goes among the blocks when it was its block's last", async () => {
    const user = userEvent.setup();
    const answer = serveRemove([pick("h1", "123"), pick("h2", "123")]);
    mount();
    await pressByKey(user, await removeButton("Blk 125 · #h3"));
    await confirmRemove(user);
    await focusDropped();

    answer.go();
    const line = await screen.findByText(SAID);
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    // After the Blk 123 group, where Blk 125's was.
    expect(line.closest("ul")).toBeNull();
    expect(line.parentElement?.previousElementSibling).toHaveTextContent("Blk 123");
  });

  it("goes between the neighbouring blocks when the block's last two went one after the other", async () => {
    const user = userEvent.setup();
    const all = [pick("h0", "122"), pick("h1", "123"), pick("h2", "123"), pick("h3", "125")];
    const order = ["h1", "h2"];
    const left = new Set<string>();
    let readFails = true;
    server({
      picks: () =>
        left.size > 0 && readFails
          ? Promise.reject(new TypeError("offline"))
          : Promise.resolve({ data: all.filter((p) => !left.has(p.household.id)) }),
      remove: () => {
        const next = order.shift();
        if (next) left.add(next);
        return Promise.resolve(undefined);
      },
    });
    mount();
    await pressByKey(user, await removeButton("Blk 123 · #h1"));
    await confirmRemove(user);
    await screen.findByText(`${SAID} What is shown may be out of date.`);
    expect(screen.getByRole("link", { name: /#h1/ })).toBeInTheDocument();

    readFails = false;
    await pressByKey(user, await removeButton("Blk 123 · #h2"));
    await confirmRemove(user);
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: /#h2/ })).toBeNull();
    });
    const line = await screen.findByText(SAID);
    await waitFor(() => {
      expect(line).toHaveFocus();
    });
    expect(screen.getAllByText(/^Removed from this session/)).toHaveLength(1);
    expect(line.closest("ul")).toBeNull();
    expect(line.parentElement?.previousElementSibling).toHaveTextContent("Blk 122");
    expect(line.parentElement?.nextElementSibling).toHaveTextContent("Blk 125");
    expect(screen.queryByRole("link", { name: /#h1/ })).toBeNull();
  });

  it("after a tap, is drawn in place once the re-read lands, and takes focus from the page", async () => {
    const user = userEvent.setup();
    const without = [pick("h1", "123"), pick("h3", "125")];
    const gate = { removed: false, reread: (): void => undefined };
    server({
      picks: () =>
        gate.removed
          ? new Promise((resolve) => {
              gate.reread = () => {
                resolve({ data: without });
              };
            })
          : Promise.resolve({ data: PICKS }),
      remove: () => {
        gate.removed = true;
        return Promise.resolve(undefined);
      },
    });
    mount();
    const opener = await removeButton("Blk 123 · #h2");
    fireEvent.click(opener);
    await confirmRemove(user);
    // The confirm closed with the row still there; a tap gave the page no button to return to.
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(document.body).toHaveFocus();

    gate.reread();
    const line = await screen.findByText(SAID);
    expect(line.closest("li")?.previousElementSibling).toHaveTextContent("#h1");
    // D-350-1: the confirm opened from the row took focus and owes it back, tap or key.
    expect(line).toHaveFocus();
  });

  it("after a tap, puts the sentence where its block was in the view the member left, whatever the browser clamped on the re-read", async () => {
    const user = userEvent.setup();
    const without = [pick("h1", "123"), pick("h2", "123")];
    let removed = false;
    server({
      picks: () => {
        if (removed) scrolledTo(900);
        return Promise.resolve({ data: removed ? without : PICKS });
      },
      remove: () => {
        removed = true;
        return Promise.resolve(undefined);
      },
    });
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      // Blk 125 is the row at 100 to 300 as it leaves; the sentence is 200 to 250 once drawn.
      const [top, bottom] =
        this.getAttribute("data-left-row") === "blocks:b125"
          ? [100, 300]
          : this.textContent === SAID
            ? [200, 250]
            : [0, 0];
      return { top, bottom, height: bottom - top } as DOMRect;
    });
    // jsdom lays nothing out: a page tall enough that a scroll down is not past its end.
    Object.defineProperty(document.documentElement, "scrollHeight", {
      value: 100000,
      configurable: true,
    });
    onTestFinished(() => {
      vi.restoreAllMocks();
      scrolledTo(0);
      Reflect.deleteProperty(document.documentElement, "scrollHeight");
    });
    scrolledTo(1000);
    mount();
    fireEvent.click(await removeButton("Blk 125 · #h3"));
    await confirmRemove(user);
    await screen.findByText(SAID);
    // Lowered to 900 with no input of the member's: the sentence, drawn 100 below the
    // row's place, is scrolled back up to it.
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 100, behavior: "instant" });
  });

  it("after a tap low in a row taller than its sentence, puts the sentence under the old tap, not the next block's link (#340)", async () => {
    const user = userEvent.setup();
    const answer = serveRemove([pick("h1", "123"), pick("h3", "125")]);
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) =>
      element.getAttribute("role") === "status"
        ? ({ scrollMarginTop: "56px" } as CSSStyleDeclaration)
        : real(element, pseudo),
    );
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      // The row is 176 tall, its Remove sits low in it, and the sentence is 66 tall.
      const [top, bottom] =
        this.getAttribute("data-left-row") === "block:b123:h2"
          ? [184, 360]
          : this.getAttribute("aria-label") === "Remove Blk 123 · #h2 from this session"
            ? [308, 352]
            : this.matches("[role=status]") || this.querySelector("[role=status]") !== null
              ? [184, 250]
              : [0, 0];
      return { top, bottom, height: bottom - top } as DOMRect;
    });
    Object.defineProperty(document.documentElement, "scrollHeight", {
      value: 100000,
      configurable: true,
    });
    onTestFinished(() => {
      vi.restoreAllMocks();
      scrolledTo(0);
      Reflect.deleteProperty(document.documentElement, "scrollHeight");
    });
    scrolledTo(1000);
    mount();
    // The confirm's click is not the tap: the opener's is kept (D-332-7).
    fireEvent.click(await removeButton("Blk 123 · #h2"), { detail: 1, clientY: 330 });
    await confirmRemove(user);
    answer.go();
    await screen.findByText(SAID);
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -113, behavior: "instant" });
  });

  it("after a tap low in a row taller than its sentence, puts the sentence under the old tap, not the next block's link, when the tap focused its button too (#339)", async () => {
    const user = userEvent.setup();
    const answer = serveRemove([pick("h1", "123"), pick("h3", "125")]);
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) =>
      element.getAttribute("role") === "status"
        ? ({ scrollMarginTop: "56px" } as CSSStyleDeclaration)
        : real(element, pseudo),
    );
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      // The row is 176 tall, its Remove sits low in it, and the sentence is 66 tall.
      const [top, bottom] =
        this.getAttribute("data-left-row") === "block:b123:h2"
          ? [184, 360]
          : this.getAttribute("aria-label") === "Remove Blk 123 · #h2 from this session"
            ? [308, 352]
            : this.matches("[role=status]") || this.querySelector("[role=status]") !== null
              ? [184, 250]
              : [0, 0];
      return { top, bottom, height: bottom - top } as DOMRect;
    });
    Object.defineProperty(document.documentElement, "scrollHeight", {
      value: 100000,
      configurable: true,
    });
    onTestFinished(() => {
      vi.restoreAllMocks();
      scrolledTo(0);
      Reflect.deleteProperty(document.documentElement, "scrollHeight");
    });
    scrolledTo(1000);
    mount();
    // The confirm's click is not the tap: the opener's is kept (D-332-7).
    // Chromium's tap focuses the button before its click; iPhone's does not.
    const opener = await removeButton("Blk 123 · #h2");
    opener.focus();
    fireEvent.click(opener, { detail: 1, clientY: 330 });
    await confirmRemove(user);
    answer.go();
    await screen.findByText(SAID);
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -113, behavior: "instant" });
    expect(screen.getByText(SAID)).toHaveFocus();
  });

  it("Keep it, with an earlier sentence showing, returns to the button that opened it", async () => {
    const user = userEvent.setup();
    const answer = serveRemove([pick("h1", "123"), pick("h3", "125")]);
    mount();
    await pressByKey(user, await removeButton("Blk 123 · #h2"));
    await confirmRemove(user);
    answer.go();
    await screen.findByText(SAID);

    const other = await removeButton("Blk 123 · #h1");
    await pressByKey(user, other);
    expect(screen.queryByText(SAID)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Keep it" }));
    await waitFor(() => {
      expect(other).toHaveFocus();
    });
  });

  it("leaves the notice for Add households above the list", async () => {
    const user = userEvent.setup();
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Add households" }));
    const sheet = within(screen.getByRole("dialog"));
    await user.click(await sheet.findByRole("checkbox", { name: /#h4/ }));
    await user.click(sheet.getByRole("button", { name: /^Add 1 household/ }));
    const notice = await screen.findByText(/^Added\./);
    expect(notice.closest("ul")).toBeNull();
    expect(notice.closest("li")).toBeNull();
  });
});

describe("adding households", () => {
  const openSheet = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Add households" }));
    return within(screen.getByRole("dialog", { name: "Add households" }));
  };

  it("offers what is on the follow-up list and not in the session, none ticked", async () => {
    mount();
    const sheet = await openSheet();
    expect(sheet.getByText("On the follow-up list, not in this session yet.")).toBeVisible();
    const box = await sheet.findByRole("checkbox", { name: "Blk 130 · #h4" });
    expect(box).not.toBeChecked();
    expect(sheet.queryByRole("checkbox", { name: /#h1/ })).toBeNull();
    // A sheet over the screen has no room for a panel of its own.
    expect(sheet.queryByRole("button", { name: /^History/ })).toBeNull();
    const add = sheet.getByRole("button", { name: "Add 0 households" });
    expect(add).toBeDisabled();
    expect(add).toHaveAccessibleDescription("Tick the households to add.");
  });

  it("adds the ticked ones, says members will see them, and re-reads", async () => {
    const { onChanged } = mount();
    const sheet = await openSheet();
    fireEvent.click(await sheet.findByRole("checkbox", { name: "Blk 130 · #h4" }));
    fireEvent.click(sheet.getByRole("button", { name: "Add 1 household" }));
    // The sheet's own count is a status too, until it has gone.
    expect(
      await screen.findByText("Added. Members will see them the next time they refresh."),
    ).toHaveAttribute("role", "status");
    expect(apiFetch).toHaveBeenCalledWith("/sessions/s1/households", {
      method: "POST",
      body: JSON.stringify({ householdIds: ["h4"] }),
    });
    expect(onChanged).toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it("just says Added for a draft, which members cannot see yet", async () => {
    mount("draft");
    const sheet = await openSheet();
    fireEvent.click(await sheet.findByRole("checkbox", { name: "Blk 130 · #h4" }));
    fireEvent.click(sheet.getByRole("button", { name: "Add 1 household" }));
    await waitFor(() => {
      expect(screen.getByText("Added.")).toBeVisible();
    });
  });

  it("says when everything on the list is already in the session, and links to On the list", async () => {
    server({ listed: () => Promise.resolve(listedPage([note("h1"), note("h2")])) });
    mount();
    const sheet = await openSheet();
    expect(
      await sheet.findByText("Every household on the follow-up list is already in this session."),
    ).toBeVisible();
    // Not the page's default, To review: the admin came to add households.
    expect(sheet.getByRole("link", { name: "Open the follow-up list" })).toHaveAttribute(
      "href",
      "/admin/follow-ups?tab=list",
    );
  });

  it("says when the follow-up list cannot be read, and reads it again", async () => {
    let fail = true;
    server({
      listed: () =>
        fail
          ? Promise.reject(new TypeError("offline"))
          : Promise.resolve(listedPage([note("h4", { blockName: "130" })])),
    });
    mount();
    const sheet = await openSheet();
    expect(await sheet.findByRole("alert")).toHaveTextContent("Could not load the follow-up list.");
    fail = false;
    fireEvent.click(sheet.getByRole("button", { name: "Try again" }));
    expect(await sheet.findByRole("checkbox", { name: "Blk 130 · #h4" })).toBeVisible();
  });

  it("says why the server refused, and reads the list again", async () => {
    server({
      add: () =>
        Promise.reject(
          new ApiRequestError(409, {
            error: {
              code: "not_on_follow_up_list",
              message:
                "A household you picked is no longer on the follow-up list. Refresh the list and pick again.",
            },
          }),
        ),
    });
    mount();
    const sheet = await openSheet();
    fireEvent.click(await sheet.findByRole("checkbox", { name: "Blk 130 · #h4" }));
    fireEvent.click(sheet.getByRole("button", { name: "Add 1 household" }));
    expect(await sheet.findByRole("alert")).toHaveTextContent(
      "A household you picked is no longer on the follow-up list.",
    );
    await waitFor(() => {
      expect(
        apiFetch.mock.calls.filter(([path]) => String(path).startsWith("/households/listed")),
      ).toHaveLength(2);
    });
  });

  it("says so plainly when the add could not be reached", async () => {
    server({ add: () => Promise.reject(new TypeError("Failed to fetch")) });
    mount();
    const sheet = await openSheet();
    fireEvent.click(await sheet.findByRole("checkbox", { name: "Blk 130 · #h4" }));
    fireEvent.click(sheet.getByRole("button", { name: "Add 1 household" }));
    expect(await sheet.findByRole("alert")).toHaveTextContent("Could not add those households.");
  });

  /* Disabled while it adds, the button loses focus to the page, outside the
     sheet (#221). Held until it has, as a real refusal is (D-208-6). */
  it("gives focus back to Add, inside the sheet, after a refusal", async () => {
    let refuse: (reason: unknown) => void = () => undefined;
    server({
      add: () =>
        new Promise((_, reject) => {
          refuse = reject;
        }),
    });
    const user = userEvent.setup();
    mount();
    const sheet = await openSheet();
    await user.click(await sheet.findByRole("checkbox", { name: "Blk 130 · #h4" }));
    const button = sheet.getByRole("button", { name: "Add 1 household" });
    await pressByKey(user, button);
    await sheet.findByRole("button", { name: "Adding…" });
    await focusDropped();

    const focusAtScroll: (Element | null)[] = [];
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {
      focusAtScroll.push(document.activeElement);
    });
    onTestFinished(() => {
      scrolled.mockRestore();
    });
    refuse(new TypeError("Failed to fetch"));
    const alert = await sheet.findByRole("alert");
    expect(button).toHaveFocus();
    expect(alert).not.toHaveFocus();
    // Back on Add before the failure is brought into view (D-208-4).
    expect(scrolled.mock.contexts).toEqual([alert]);
    expect(focusAtScroll).toEqual([button]);
  });

  /* Said atop the list, it was above the view once the list was scrolled
     to tick a household, at every text size (#232). */
  it("says a failed add just above Add's bar, and brings it into view as it is drawn", async () => {
    server({ add: () => Promise.reject(new TypeError("Failed to fetch")) });
    mount();
    const sheet = await openSheet();
    fireEvent.click(await sheet.findByRole("checkbox", { name: "Blk 130 · #h4" }));
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    onTestFinished(() => {
      scrolled.mockRestore();
    });
    const add = sheet.getByRole("button", { name: "Add 1 household" });
    fireEvent.click(add);

    const alert = await sheet.findByRole("alert");
    expect(alert).toHaveTextContent("Could not add those households.");
    expect(
      sheet.getByRole("checkbox", { name: "Blk 130 · #h4" }).compareDocumentPosition(alert),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    const bar = alert.nextElementSibling;
    expect(bar).toHaveAttribute("data-sheet-actions");
    expect(bar).toContainElement(add);
    expect(scrolled.mock.contexts).toEqual([alert]);
    expect(scrolled.mock.calls).toEqual([[{ block: "nearest" }]]);
  });

  /* The read that empties the pick puts why Add waits in its bar, which
     grew over the failure kept above it (#232). */
  it.each([
    ["comes back without the household", () => Promise.resolve(listedPage([note("h1")]))],
    ["cannot be read", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("brings a kept failure into view again once the list read after it %s", async (_, answer) => {
    let reads = 0;
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server({
      listed: () =>
        ++reads === 1
          ? Promise.resolve(listedPage([note("h1"), note("h4", { blockName: "130" })]))
          : held.then(answer),
      add: () =>
        Promise.reject(
          new ApiRequestError(409, {
            error: {
              code: "not_on_follow_up_list",
              message:
                "A household you picked is no longer on the follow-up list. Refresh the list and pick again.",
            },
          }),
        ),
    });
    mount();
    const sheet = await openSheet();
    fireEvent.click(await sheet.findByRole("checkbox", { name: "Blk 130 · #h4" }));
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    onTestFinished(() => {
      scrolled.mockRestore();
    });
    fireEvent.click(sheet.getByRole("button", { name: "Add 1 household" }));
    const alert = await sheet.findByRole("alert");
    expect(scrolled.mock.contexts).toEqual([alert]);

    release();
    expect(
      await sheet.findByRole("button", { description: "Tick the households to add." }),
    ).toBeDisabled();
    expect(alert).toHaveTextContent("A household you picked is no longer on the follow-up list.");
    expect(scrolled.mock.contexts).toEqual([alert, alert]);
  });

  it("holds more than one request may add, and says so beside the button", async () => {
    const many = Array.from({ length: 201 }, (_, index) =>
      note(`x${String(index)}`, { blockName: "130" }),
    );
    server({ listed: () => Promise.resolve(listedPage(many)) });
    mount();
    const sheet = await openSheet();
    fireEvent.click(await sheet.findByRole("button", { name: "Tick all" }));
    const add = sheet.getByRole("button", { name: "Add 201 households" });
    expect(add).toBeDisabled();
    expect(add).toHaveAccessibleDescription("Tick 200 households or fewer at a time.");
    fireEvent.click(sheet.getByRole("checkbox", { name: "Blk 130 · #x0" }));
    expect(sheet.getByRole("button", { name: "Add 200 households" })).toBeEnabled();
  });

  it("closes on Cancel with nothing added", async () => {
    mount();
    const sheet = await openSheet();
    fireEvent.click(sheet.getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(apiFetch).not.toHaveBeenCalledWith("/sessions/s1/households", expect.anything());
  });

  it("sits above the bottom nav", async () => {
    mount();
    await openSheet();
    expect(screen.getByRole("dialog").parentElement).toHaveClass("z-50");
  });
});

describe("a read that fails after the households were shown (#301)", () => {
  it("keeps the rows and says nothing when the screen's poll fails", async () => {
    let fail = false;
    server({
      picks: () =>
        fail ? Promise.reject(new TypeError("offline")) : Promise.resolve({ data: PICKS }),
    });
    const { rerender } = mount();
    const row = await screen.findByRole("link", { name: /#h2/ });
    fail = true;
    rerender(
      <SessionHouseholds
        session={session()}
        blocks={[]}
        tick={1}
        onChanged={vi.fn()}
        onCounted={vi.fn()}
      />,
    );
    await waitFor(() => {
      expect(reads()).toBe(2);
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(screen.getByRole("link", { name: /#h2/ })).toBe(row);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the row when the re-read after Remove fails, says so, and Try again reads it", async () => {
    const user = userEvent.setup();
    let removed = false;
    let failRead = false;
    let remove: () => void = () => undefined;
    server({
      picks: () =>
        failRead
          ? Promise.reject(new TypeError("offline"))
          : Promise.resolve({
              data: removed ? PICKS.filter((one) => one.household.id !== "h2") : PICKS,
            }),
      remove: () =>
        new Promise((resolve) => {
          remove = () => {
            removed = true;
            resolve(undefined);
          };
        }),
    });
    mount();
    const opener = await screen.findByRole("button", {
      name: "Remove Blk 123 · #h2 from this session",
    });
    await pressByKey(user, opener);
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove from session" }),
    );
    await focusDropped();

    failRead = true;
    await act(async () => {
      remove();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Could not load this session's households. What is shown may be out of date.",
    );
    expect(screen.getByRole("link", { name: /#h2/ })).toBeInTheDocument();
    await waitFor(() => {
      expect(opener).toHaveFocus();
    });

    failRead = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: /#h2/ })).toBeNull();
    });
    expect(
      screen.getByText("Removed from this session. It is still on the follow-up list."),
    ).toBeInTheDocument();
  });

  it.each([
    ["no scroll", false, true],
    ["a wheel after the failure", true, false],
  ])(
    "gives the sentence focus when a later poll draws it after a failed re-read, by key: %s",
    async (_name, scrolled, comesIntoView) => {
      const user = userEvent.setup();
      const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
      let removed = false;
      let failRead = false;
      let remove: () => void = () => undefined;
      server({
        picks: () =>
          failRead
            ? Promise.reject(new TypeError("offline"))
            : Promise.resolve({
                data: removed ? PICKS.filter((one) => one.household.id !== "h2") : PICKS,
              }),
        remove: () =>
          new Promise((resolve) => {
            remove = () => {
              removed = true;
              resolve(undefined);
            };
          }),
      });
      const { rerender } = mount();
      const opener = await screen.findByRole("button", {
        name: "Remove Blk 123 · #h2 from this session",
      });
      await pressByKey(user, opener);
      await user.click(
        within(screen.getByRole("alertdialog")).getByRole("button", {
          name: "Remove from session",
        }),
      );
      await focusDropped();
      failRead = true;
      await act(async () => {
        remove();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      // The list says it, and so does the row whose change saved (D-315-5).
      expect(await screen.findAllByText(/What is shown may be out of date/)).toHaveLength(2);
      await waitFor(() => {
        expect(opener).toHaveFocus();
      });

      failRead = false;
      if (scrolled) fireEvent.wheel(document.body);
      scrollIntoView.mockClear();
      rerender(
        <SessionHouseholds
          session={session()}
          blocks={[]}
          tick={1}
          onChanged={vi.fn()}
          onCounted={vi.fn()}
        />,
      );
      const sentence = await screen.findByText(
        "Removed from this session. It is still on the follow-up list.",
      );
      expect(sentence).toHaveFocus();
      // D-301-22 for a scroll the app never saw; a member who scrolled keeps their place (#338).
      expect(scrollIntoView.mock.calls.length > 0).toBe(comesIntoView);
    },
  );

  it("a poll that clears the reload line with the page at its end scrolls nothing (#338)", async () => {
    const user = userEvent.setup();
    let removed = false;
    let failRead = false;
    let remove: () => void = () => undefined;
    server({
      picks: () =>
        failRead
          ? Promise.reject(new TypeError("offline"))
          : Promise.resolve({
              data: removed ? PICKS.filter((one) => one.household.id !== "h2") : PICKS,
            }),
      remove: () =>
        new Promise((resolve) => {
          remove = () => {
            removed = true;
            resolve(undefined);
          };
        }),
    });
    // The 84px reload line sits above the view; the member is at the page's foot.
    const LINE = 84;
    const FOOT = 916;
    let wanted = FOOT;
    const reloadLine = () =>
      Array.from(document.querySelectorAll<HTMLElement>(".scroll-clear-nav")).find(
        (slot) => !slot.hidden && slot.textContent.startsWith("Could not load"),
      );
    const end = () => (reloadLine() === undefined ? FOOT : FOOT + LINE);
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      get: () => Math.min(wanted, end()),
    });
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(
      () => end() + window.innerHeight,
    );
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const shown = reloadLine();
      if (this === shown) return new DOMRect(0, -400, 300, LINE);
      const top = shown === undefined ? -400 : -400 + LINE;
      return new DOMRect(0, top, 300, 0);
    });
    const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation((options?: unknown) => {
      if (typeof options === "object" && options !== null && "top" in options) {
        wanted = Math.min(wanted, end()) + Number(options.top);
      }
    });
    onTestFinished(() => {
      vi.restoreAllMocks();
      scrolledTo(0);
    });
    const { rerender } = mount();
    const opener = await screen.findByRole("button", {
      name: "Remove Blk 123 · #h2 from this session",
    });
    await pressByKey(user, opener);
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove from session" }),
    );
    await focusDropped();
    failRead = true;
    await act(async () => {
      remove();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await screen.findAllByText(/What is shown may be out of date/);
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: LINE, behavior: "instant" });
    expect(window.scrollY).toBe(FOOT + LINE);

    // The member scrolled to the foot (a scroll the app sees), then the next poll reads.
    fireEvent.wheel(document.body);
    scrollBy.mockClear();
    failRead = false;
    rerender(
      <SessionHouseholds
        session={session()}
        blocks={[]}
        tick={1}
        onChanged={vi.fn()}
        onCounted={vi.fn()}
      />,
    );
    await screen.findByText("Removed from this session. It is still on the follow-up list.");
    // The browser clamped the page to the shorter one: that already kept the last row still.
    expect(window.scrollY).toBe(FOOT);
    expect(scrollBy).not.toHaveBeenCalled();
  });
});

/* A Remove that saved, then a re-read that failed: the row says so (D-315-5). */
describe("a saved Remove whose re-read fails (#315)", () => {
  let scrollBy: MockInstance<Window["scrollBy"]>;

  const SAID =
    "Removed from this session. It is still on the follow-up list. What is shown may be out of date.";

  beforeEach(() => {
    scrollBy = linesPushDown();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /* The remove saves when the test says; every read after it fails, until `heal`. */
  function serveRemove(gone: string) {
    const control = {
      saved: false,
      heal: false,
      keep: false,
      release: (): void => undefined,
      fail: (): void => undefined,
    };
    server({
      picks: () =>
        control.saved && !control.heal
          ? new Promise((_, reject) => {
              control.fail = () => {
                reject(new TypeError("offline"));
              };
            })
          : Promise.resolve({
              data:
                control.heal && !control.keep
                  ? PICKS.filter((one) => one.household.id !== gone)
                  : PICKS,
            }),
      remove: () =>
        new Promise((resolve) => {
          control.release = () => {
            control.saved = true;
            resolve(undefined);
          };
        }),
    });
    return control;
  }

  async function removeIt(
    user: ReturnType<typeof userEvent.setup>,
    control: { release: () => void; fail: () => void },
    door: string,
    byKey = true,
  ) {
    const opener = await screen.findByRole("button", {
      name: `Remove Blk ${door} from this session`,
    });
    if (byKey) await pressByKey(user, opener);
    else fireEvent.click(opener, { detail: 1 });
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove from session" }),
    );
    if (byKey) await focusDropped();
    await act(async () => {
      control.release();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    // The re-read fails once the confirmation has gone, as it does over a slow link.
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    await act(async () => {
      control.fail();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    return opener;
  }

  it("says it just above Remove, a plain line, with the row and focus where they were", async () => {
    const user = userEvent.setup();
    const control = serveRemove("h2");
    mount();
    const opener = await removeIt(user, control, "123 · #h2");

    const line = await screen.findByText(SAID);
    expect(line).not.toHaveAttribute("role");
    expect(line).not.toHaveAttribute("tabindex");
    expect(line.querySelector("button, a, input")).toBeNull();
    expect(line.compareDocumentPosition(opener) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(line.closest("li")).toContainElement(screen.getByRole("link", { name: /#h2/ }));
    await waitFor(() => {
      expect(opener).toHaveFocus();
    });
    expect(screen.getByRole("status")).toHaveTextContent("What is shown may be out of date.");
  });

  it("says it on a block's last household, which the sentence would have named by the block", async () => {
    const user = userEvent.setup();
    const control = serveRemove("h3");
    mount();
    await removeIt(user, control, "125 · #h3");

    const line = await screen.findByText(SAID);
    expect(line.closest("li")).toContainElement(screen.getByRole("link", { name: /#h3/ }));
    expect(screen.getAllByText(SAID)).toHaveLength(1);
  });

  it("keeps the pressed button where it was, and the rows above shift up, while the member is at it after a tap", async () => {
    const user = userEvent.setup();
    const control = serveRemove("h2");
    mount();
    await removeIt(user, control, "123 · #h2", false);

    await screen.findByText(SAID);
    expect(scrollBy).toHaveBeenCalledWith({ top: LINE_HEIGHT, behavior: "instant" });
  });

  it("moves nothing once focus has moved on", async () => {
    const control = serveRemove("h2");
    mount();
    const opener = await screen.findByRole("button", {
      name: "Remove Blk 123 · #h2 from this session",
    });
    fireEvent.click(opener);
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove from session" }),
    );
    await act(async () => {
      control.release();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    // Focus can move on only once the confirmation has gone and the page is no longer inert,
    // and a link takes it without a sheet, whose inert page would be held still behind it.
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    const link = (await screen.findAllByRole("link"))[0];
    link?.focus();
    expect(link).toHaveFocus();
    await act(async () => {
      control.fail();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await screen.findByText(SAID);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("goes with the next whole read, and the row leaves with its sentence", async () => {
    const user = userEvent.setup();
    const control = serveRemove("h2");
    mount();
    await removeIt(user, control, "123 · #h2");
    await screen.findByText(SAID);

    control.heal = true;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("Loaded.");
    expect(screen.queryByText(SAID)).toBeNull();
    expect(
      screen.getByText("Removed from this session. It is still on the follow-up list."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /#h2/ })).toBeNull();
  });

  it("goes with a whole read that keeps the row, as a tick's does", async () => {
    const user = userEvent.setup();
    const control = serveRemove("h2");
    mount();
    await removeIt(user, control, "123 · #h2");
    await screen.findByText(SAID);

    control.heal = true;
    control.keep = true;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("Loaded.");
    expect(screen.queryByText(SAID)).toBeNull();
    expect(screen.getByRole("link", { name: /#h2/ })).toBeInTheDocument();
  });

  it("says nothing for a Remove that was refused", async () => {
    const user = userEvent.setup();
    server({ remove: () => Promise.reject(new TypeError("offline")) });
    mount();
    const opener = await screen.findByRole("button", {
      name: "Remove Blk 123 · #h2 from this session",
    });
    await pressByKey(user, opener);
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove from session" }),
    );
    await screen.findByRole("alert");
    expect(screen.queryByText(/What is shown may be out of date/)).toBeNull();
  });
});
