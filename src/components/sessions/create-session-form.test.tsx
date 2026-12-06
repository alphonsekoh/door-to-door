import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { CreateSessionForm } from "@/components/sessions/create-session-form";
import type { FollowUp } from "@/generated/types.gen";
import { ApiRequestError } from "@/lib/api-client";
import type * as ApiClientModule from "@/lib/api-client";
import { focusDropped, pressByKey } from "../../../test/focus-dropped";
import { clearFocusCalls, focusCallsOn } from "../../../test/inert-focus";
import { listedPage } from "../../../test/listed-page";
import { landWhileTyping } from "../../../test/land-while-typing";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof ApiClientModule>("@/lib/api-client");
  return { ...actual, apiFetch };
});

function listed(
  householdId: string,
  blockName: string,
  unitNumber: string,
  note: string,
): FollowUp {
  return {
    id: `${householdId}-${note}`,
    householdId,
    blockId: `b-${blockName}`,
    blockName,
    unitNumber,
    visitId: null,
    status: "listed",
    author: { id: "a1", name: "Admin", image: null },
    note,
    dueDate: null,
    doneAt: null,
    doneBy: null,
    listedAt: null,
    listedBy: null,
    deletedAt: null,
    deletedBy: null,
    deleteReason: null,
    waitingSuggestionBy: null,
    createdAt: "2026-10-01T00:00:00.000Z",
  };
}

/* Three households on the list: two in Blk 123 (one with two notes), one in Blk 125. */
const LIST = [
  listed("h2", "125", "#01-01", "Ask about Sunday"),
  listed("h1", "123", "#05-123", "Bring the flyer"),
  listed("h1", "123", "#05-123", "Ask for the father"),
  listed("h3", "123", "#02-201", "Call after 7pm"),
];

const page = (data: FollowUp[]) => listedPage(data);

/* The follow-up list, read when the form opens, and what a create answers. */
function server({
  list = () => Promise.resolve(page(LIST)),
  create = () => Promise.resolve({ id: "s1", status: "draft" }),
}: {
  list?: () => Promise<unknown>;
  create?: () => Promise<unknown>;
} = {}) {
  apiFetch.mockImplementation((path: string) =>
    path.startsWith("/households/listed") ? list() : create(),
  );
}

const creates = () =>
  apiFetch.mock.calls
    .filter(([path]) => path === "/sessions")
    .map(([, init]) => JSON.parse((init as { body: string }).body) as unknown);

async function open(onCreated = vi.fn()) {
  const user = userEvent.setup();
  render(<CreateSessionForm onCreated={onCreated} />);
  await user.click(screen.getByRole("button", { name: "New session" }));
  return user;
}

async function followUp(onCreated = vi.fn()) {
  const user = await open(onCreated);
  await user.click(screen.getByRole("radio", { name: /Follow-up/ }));
  await user.type(screen.getByLabelText("Name this session"), "Revisits");
  return user;
}

const create = () => screen.getByRole("button", { name: "Create draft" });
const picker = () => within(screen.getByRole("group", { name: "Households to visit" }));

const leftTheList = () =>
  new ApiRequestError(409, {
    error: {
      code: "not_on_follow_up_list",
      message:
        "A household you picked is no longer on the follow-up list. Refresh the list and pick again.",
    },
  });

/* Every scroll from here on, and where focus was at each. */
function watchScrolls() {
  const focusAtScroll: (Element | null)[] = [];
  const scrolled = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {
    focusAtScroll.push(document.activeElement);
  });
  onTestFinished(() => {
    scrolled.mockRestore();
  });
  return { scrolled, focusAtScroll };
}

/* The first read of the list answers at once; every later one is handed to `reread`. */
function rereadList(reread: () => Promise<unknown>): () => Promise<unknown> {
  let reads = 0;
  return () => {
    reads += 1;
    return reads === 1 ? Promise.resolve(page(LIST)) : reread();
  };
}

/* The panel is its own component with its own tests: here it only has to open
   for the right door and report a change. */
vi.mock("@/components/households/household-history-sheet", () => ({
  HouseholdHistorySheet: ({
    householdId,
    door,
    onClose,
    onChanged,
    returnFocus,
  }: {
    householdId: string;
    door: string;
    onClose: () => void;
    onChanged: () => void;
    returnFocus: { current: HTMLElement | null };
  }) => (
    <div role="dialog" aria-label={`History of ${door}`} data-household={householdId}>
      <button type="button" onClick={onChanged}>
        Change
      </button>
      <button
        type="button"
        onClick={() => {
          onClose();
          returnFocus.current?.focus();
        }}
      >
        Close panel
      </button>
    </div>
  ),
}));

beforeEach(() => {
  vi.clearAllMocks();
  server();
});

describe("CreateSessionForm", () => {
  it("stays out of the way until asked for", () => {
    render(<CreateSessionForm onCreated={vi.fn()} />);
    expect(screen.queryByLabelText("Name this session")).not.toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("creates a draft, not a running outing", async () => {
    const onCreated = vi.fn();
    const user = await open(onCreated);
    await user.type(screen.getByLabelText("Name this session"), "Saturday morning");
    await user.click(create());

    await waitFor(() => {
      expect(onCreated).toHaveBeenCalled();
    });
    expect(creates()).toEqual([{ title: "Saturday morning", kind: "regular" }]);
  });

  it("asks what kind of session it is, door-to-door unless chosen otherwise", async () => {
    await open();
    const kinds = screen.getByRole("group", { name: "What kind of session?" });
    expect(screen.getByRole("radio", { name: /Door-to-door/ })).toBeChecked();
    expect(kinds).toHaveTextContent("Knock on every unit in the blocks you attach.");
    expect(kinds).toHaveTextContent(
      "Go back to households you pick from the follow-up list. Members can record any unit in its blocks; a visit at a listed household marks its follow-up done.",
    );
    expect(kinds).toHaveTextContent("You can't change this later.");
  });

  it("refuses an outing with no name, before a round trip", async () => {
    const user = await open();
    await user.click(create());
    expect(await screen.findByRole("alert")).toHaveTextContent("Give the session a name.");
    expect(creates()).toEqual([]);
  });

  it("treats whitespace as no name", async () => {
    const user = await open();
    await user.type(screen.getByLabelText("Name this session"), "   ");
    await user.click(create());
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(creates()).toEqual([]);
  });

  it("keeps what was typed when the server refuses", async () => {
    server({
      create: () =>
        Promise.reject(
          new ApiRequestError(409, {
            error: { code: "conflict", message: "A session with that name already exists." },
          }),
        ),
    });
    const user = await open();
    await user.type(screen.getByLabelText("Name this session"), "Saturday morning");
    await user.click(create());
    expect(await screen.findByRole("alert")).toHaveTextContent("already exists");
    expect(screen.getByLabelText("Name this session")).toHaveValue("Saturday morning");
  });

  it("says its own sentence, not the browser's, when the create gets no answer (#194)", async () => {
    server({ create: () => Promise.reject(new TypeError("Load failed")) });
    const user = await open();
    await user.type(screen.getByLabelText("Name this session"), "Saturday morning");
    await user.click(create());
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not create the session.");
    expect(screen.getByLabelText("Name this session")).toHaveValue("Saturday morning");
  });

  /* Disabled while it saves, Create draft loses focus to the page (#221).
     Held until it has, as a real refusal is (D-208-6). */
  it("gives focus back to Create draft after a refusal", async () => {
    let refuse: (reason: unknown) => void = () => undefined;
    server({
      create: () =>
        new Promise((_, reject) => {
          refuse = reject;
        }),
    });
    const user = await open();
    await user.type(screen.getByLabelText("Name this session"), "Saturday morning");
    const button = create();
    await pressByKey(user, button);
    await screen.findByRole("button", { name: "Creating…" });
    await focusDropped();

    const { scrolled, focusAtScroll } = watchScrolls();
    refuse(new TypeError("Load failed"));
    const alert = await screen.findByRole("alert");
    expect(button).toHaveFocus();
    expect(alert).not.toHaveFocus();
    // Back on Create draft before the two are brought into view (D-208-4).
    expect(scrolled.mock.contexts).toEqual([alert.parentElement]);
    expect(focusAtScroll).toEqual([button]);
  });

  /* The form leaves with the draft it made, and New session takes its place:
     focus goes there, and is brought into view (#233, D-233-5). */
  it("gives focus to New session once the draft is created and the form has gone", async () => {
    let finish: (value: unknown) => void = () => undefined;
    server({
      create: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    });
    const onCreated = vi.fn();
    const user = await open(onCreated);
    await user.type(screen.getByLabelText("Name this session"), "Saturday morning");
    await pressByKey(user, create());
    await screen.findByRole("button", { name: "Creating…" });
    await focusDropped();

    const { scrolled } = watchScrolls();
    finish({ id: "s1", title: "Saturday morning", status: "draft" });
    const opener = await screen.findByRole("button", { name: "New session" });
    expect(opener).toHaveFocus();
    expect(scrolled.mock.contexts).toEqual([opener]);
    expect(scrolled).toHaveBeenCalledWith({ block: "nearest" });
    expect(onCreated).toHaveBeenCalledTimes(1);
  });

  /* Said atop the form, a failure pushed Create draft under the install
     banner, and at the largest text was above the screen (#232). */
  it("says a failure under Create draft, and brings the two into view together, clear of the nav", async () => {
    server({ create: () => Promise.reject(new TypeError("Load failed")) });
    const { scrolled } = watchScrolls();
    const user = await open();
    await user.type(screen.getByLabelText("Name this session"), "Saturday morning");
    // Nothing moves as the form opens (D-213-3).
    expect(scrolled).not.toHaveBeenCalled();
    const button = create();
    await user.click(button);

    const alert = await screen.findByRole("alert");
    expect(button.compareDocumentPosition(alert)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    const actions = alert.parentElement;
    expect(actions).toContainElement(button);
    // No Save docks on Sessions, so the nav's room alone (D-195-1).
    expect(actions).toHaveClass("scroll-clear-nav");
    expect(scrolled.mock.contexts).toEqual([actions]);
    expect(scrolled.mock.calls).toEqual([[{ block: "nearest" }]]);
  });

  it("copes with a non-Error failure", async () => {
    const user = await open();
    await user.type(screen.getByLabelText("Name this session"), "Saturday");
    // The list was read on opening; the next request is the create.
    apiFetch.mockRejectedValueOnce("boom");
    await user.click(create());
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not create the session.");
  });

  /* WebKit can run the list's answer inside the input event of the name
     being typed, and Create draft then found it empty (#171). */
  it("keeps a name typed as the follow-up list lands", async () => {
    let answer: (value: unknown) => void = () => undefined;
    server({
      list: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    const user = await open();
    const field = screen.getByLabelText<HTMLInputElement>("Name this session");

    await landWhileTyping(field, "Saturday morning", () => {
      answer(page(LIST));
    });

    expect(field).toHaveValue("Saturday morning");
    // The list landed all the same.
    await user.click(screen.getByRole("radio", { name: /Follow-up/ }));
    expect(picker().getByRole("status")).toHaveTextContent("3 of 3 households ticked");
    await user.click(create());
    await waitFor(() => {
      expect(creates()).toEqual([
        { title: "Saturday morning", kind: "follow_up", householdIds: ["h3", "h1", "h2"] },
      ]);
    });
  });

  it("folds away again on cancel", async () => {
    const user = await open();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "New session" })).toBeInTheDocument();
  });
});

describe("creating a follow-up session", () => {
  it("ticks everything on the follow-up list, grouped by block, and sends it", async () => {
    const onCreated = vi.fn();
    const user = await followUp(onCreated);
    expect(screen.getByLabelText("Name this session")).toHaveAttribute(
      "placeholder",
      "Follow-up visits, Saturday",
    );
    const group = picker();
    expect(
      group.getByText(
        "Everything on the follow-up list is ticked. Untick any you won't visit in this session.",
      ),
    ).toBeVisible();
    expect(group.getByRole("status")).toHaveTextContent("3 of 3 households ticked");
    const boxes = group.getAllByRole("checkbox", { name: /^Blk / });
    expect(boxes.map((box) => box.getAttribute("aria-label"))).toEqual([
      "Blk 123 · #02-201",
      "Blk 123 · #05-123",
      "Blk 125 · #01-01",
    ]);
    expect(boxes.every((box) => (box as HTMLInputElement).checked)).toBe(true);
    // The first note says what the visit is for; the rest are counted.
    expect(group.getByRole("checkbox", { name: "Blk 123 · #05-123" })).toHaveAccessibleDescription(
      "Bring the flyer",
    );
    expect(group.getByText("+1 more")).toBeVisible();

    await user.click(create());
    await waitFor(() => {
      expect(onCreated).toHaveBeenCalled();
    });
    expect(creates()).toEqual([
      { title: "Revisits", kind: "follow_up", householdIds: ["h3", "h1", "h2"] },
    ]);
  });

  it("leaves out the households unticked", async () => {
    const user = await followUp();
    await user.click(picker().getByRole("checkbox", { name: "Blk 125 · #01-01" }));
    expect(picker().getByRole("status")).toHaveTextContent("2 of 3 households ticked");
    await user.click(create());
    await waitFor(() => {
      expect(creates()).toEqual([
        { title: "Revisits", kind: "follow_up", householdIds: ["h3", "h1"] },
      ]);
    });
  });

  it("needs at least one household, and says so beside Create draft", async () => {
    const user = await followUp();
    await user.click(picker().getByRole("button", { name: "Untick all" }));
    expect(picker().getByRole("status")).toHaveTextContent("0 of 3 households ticked");
    expect(create()).toBeDisabled();
    expect(create()).toHaveAccessibleDescription("Tick at least one household to visit.");

    await user.click(picker().getByRole("button", { name: "Tick all" }));
    expect(create()).toBeEnabled();
    expect(create()).not.toHaveAccessibleDescription();
  });

  it("holds more households than one session may be created with, and says what to do", async () => {
    const long = Array.from({ length: 201 }, (_, index) =>
      listed(`x${String(index)}`, "130", `#${String(index).padStart(3, "0")}`, "Go back"),
    );
    server({ list: () => Promise.resolve(page(long)) });
    const user = await followUp();
    expect(await picker().findByRole("status")).toHaveTextContent("201 of 201 households ticked");
    expect(create()).toBeDisabled();
    expect(create()).toHaveAccessibleDescription(
      "Tick 200 households or fewer. You can add more once it is created.",
    );
    await user.click(picker().getByRole("checkbox", { name: "Blk 130 · #000" }));
    expect(create()).toBeEnabled();
  });

  it("waits for the follow-up list before it can be created", async () => {
    server({ list: () => new Promise(() => undefined) });
    await followUp();
    expect(create()).toBeDisabled();
    expect(create()).toHaveAccessibleDescription("Loading the follow-up list…");
    expect(screen.queryByRole("group", { name: "Households to visit" })).toBeNull();
  });

  it("says when the follow-up list cannot be read, and reads it again on request", async () => {
    let fail = true;
    server({
      list: () => (fail ? Promise.reject(new TypeError("offline")) : Promise.resolve(page(LIST))),
    });
    const user = await followUp();
    expect(create()).toHaveAccessibleDescription("Could not load the follow-up list.");
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("group", { name: "Households to visit" })).toBeVisible();
    expect(create()).toBeEnabled();
  });

  it("sends the admin to On the list when the follow-up list is empty", async () => {
    server({ list: () => Promise.resolve(page([])) });
    const user = await open();
    const kinds = within(screen.getByRole("group", { name: "What kind of session?" }));
    expect(await kinds.findByText("Add households to the follow-up list first.")).toBeVisible();
    // Not the page's default, To review: the admin came to add households.
    expect(kinds.getByRole("link", { name: "Open the follow-up list" })).toHaveAttribute(
      "href",
      "/admin/follow-ups?tab=list",
    );

    await user.click(screen.getByRole("radio", { name: /Follow-up/ }));
    await user.type(screen.getByLabelText("Name this session"), "Revisits");
    expect(screen.queryByRole("group", { name: "Households to visit" })).toBeNull();
    expect(create()).toBeDisabled();
    // Shorter beside the button: the card above already says what to do.
    expect(create()).toHaveAccessibleDescription("Nothing on the follow-up list yet.");
    expect(screen.getAllByText("Add households to the follow-up list first.")).toHaveLength(1);

    // A door-to-door session needs nothing from the list.
    await user.click(screen.getByRole("radio", { name: /Door-to-door/ }));
    expect(create()).toBeEnabled();
  });

  it("reads the list again when a household left it, keeping what was unticked", async () => {
    server({
      // #01-01 in Blk 125 was resolved meanwhile; a new door was listed.
      list: rereadList(() =>
        Promise.resolve(
          page([
            ...LIST.filter((note) => note.householdId !== "h2"),
            listed("h4", "130", "#03-03", "New"),
          ]),
        ),
      ),
      create: () => Promise.reject(leftTheList()),
    });
    const user = await followUp();
    await user.click(picker().getByRole("checkbox", { name: "Blk 123 · #02-201" }));
    await user.click(create());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "A household you picked is no longer on the follow-up list. Refresh the list and pick again.",
    );
    await waitFor(() => {
      expect(picker().getByRole("status")).toHaveTextContent("2 of 3 households ticked");
    });
    expect(picker().getByRole("checkbox", { name: "Blk 123 · #02-201" })).not.toBeChecked();
    expect(picker().getByRole("checkbox", { name: "Blk 130 · #03-03" })).toBeChecked();
    expect(picker().queryByRole("checkbox", { name: "Blk 125 · #01-01" })).toBeNull();
  });

  /* The list is read again without being cleared, but Create draft waits for
     it, and focus, dropped by the press, comes back to it once the read lands
     (#221, D-221-15). Both are held, as real ones are (D-208-6). */
  it("keeps Create draft disabled while the list is read again, then gives focus back once", async () => {
    let reread: (value: unknown) => void = () => undefined;
    let refuse: (reason: unknown) => void = () => undefined;
    server({
      list: rereadList(
        () =>
          new Promise((resolve) => {
            reread = resolve;
          }),
      ),
      create: () =>
        new Promise((_, reject) => {
          refuse = reject;
        }),
    });
    const user = await followUp();
    const button = create();
    await pressByKey(user, button);
    await screen.findByRole("button", { name: "Creating…" });
    await focusDropped();

    const { scrolled, focusAtScroll } = watchScrolls();
    refuse(leftTheList());
    const alert = await screen.findByRole("alert");
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription("Loading the follow-up list…");
    // The rows stay mounted, so a sort, a filter and an open panel survive.
    expect(picker().getByRole("status")).toHaveTextContent("3 of 3 households ticked");
    expect(document.body).toHaveFocus();
    const actions = alert.parentElement;
    expect(scrolled.mock.contexts).toEqual([actions]);

    // Neither a press nor Enter in the name can send it again meanwhile.
    await user.click(button);
    await user.type(screen.getByLabelText("Name this session"), "{Enter}");
    expect(creates()).toHaveLength(1);
    // Typing took focus to the name; the page is where it falls once that is let go.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();

    clearFocusCalls();
    reread(page(LIST.filter((note) => note.householdId !== "h2")));
    await waitFor(() => {
      expect(button).toBeEnabled();
    });
    expect(button).toHaveFocus();
    expect(focusCallsOn(button)).toHaveLength(1);
    expect(alert).not.toHaveFocus();
    expect(picker().getByRole("status")).toHaveTextContent("2 of 2 households ticked");
    /* The households came back above Create draft, so its failure is
       brought into view again (D-226-4), once focus is back on it. */
    expect(scrolled.mock.contexts).toEqual([actions, actions]);
    expect(focusAtScroll).toEqual([document.body, button]);
  });

  it("keeps Create draft disabled, with Try again, when the list cannot be read again", async () => {
    let refuse: (reason: unknown) => void = () => undefined;
    let again: () => Promise<unknown> = () => Promise.reject(new TypeError("offline"));
    let reads = 0;
    server({
      list: () => {
        reads += 1;
        return reads === 1 ? Promise.resolve(page(LIST)) : again();
      },
      create: () =>
        new Promise((_, reject) => {
          refuse = reject;
        }),
    });
    const user = await followUp();
    const button = create();
    await pressByKey(user, button);
    await screen.findByRole("button", { name: "Creating…" });
    await focusDropped();

    refuse(leftTheList());
    expect(await screen.findByRole("alert")).toHaveTextContent("no longer on the follow-up list");
    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription("Could not load the follow-up list.");
    // The rows are still there, and focus has nowhere to go but the page.
    expect(picker().getByRole("status")).toHaveTextContent("3 of 3 households ticked");
    expect(document.body).toHaveFocus();

    again = () => Promise.resolve(page(LIST.filter((note) => note.householdId !== "h2")));
    await user.click(retry);
    await waitFor(() => {
      expect(button).toBeEnabled();
    });
    expect(button).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(picker().getByRole("status")).toHaveTextContent("2 of 2 households ticked");
  });

  it("lets a read after a change in the history panel clear a re-read that failed", async () => {
    let again: () => Promise<unknown> = () => Promise.reject(new TypeError("offline"));
    let reads = 0;
    server({
      list: () => {
        reads += 1;
        return reads === 1 ? Promise.resolve(page(LIST)) : again();
      },
      create: () => Promise.reject(leftTheList()),
    });
    const user = await followUp();
    await user.click(create());
    await screen.findByRole("button", { name: "Try again" });

    again = () => Promise.resolve(page(LIST));
    await user.click(picker().getByRole("button", { name: "History for Blk 123 · #05-123" }));
    await user.click(await screen.findByRole("button", { name: "Change" }));
    await waitFor(() => {
      expect(create()).toBeEnabled();
    });
  });

  it("keeps the sort and the filters when a household left the list", async () => {
    server({
      list: rereadList(() => Promise.resolve(page(LIST.filter((n) => n.householdId !== "h2")))),
      create: () => Promise.reject(leftTheList()),
    });
    const user = await followUp();
    await user.click(
      within(picker().getByRole("columnheader", { name: /Interest/ })).getByRole("button"),
    );
    await user.type(picker().getByRole("searchbox", { name: "Search households" }), "05");
    await user.click(create());
    await screen.findByRole("alert");
    await waitFor(() => {
      expect(picker().getByRole("status")).toHaveTextContent("2 of 2 households ticked");
    });
    expect(picker().getByRole("columnheader", { name: /Interest/ })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
    expect(picker().getByRole("searchbox", { name: "Search households" })).toHaveValue("05");
  });

  it("starts the next session as door-to-door again", async () => {
    const user = await followUp();
    await user.click(create());
    await user.click(await screen.findByRole("button", { name: "New session" }));
    expect(screen.getByRole("radio", { name: /Door-to-door/ })).toBeChecked();
  });
});

describe("planning a follow-up session", () => {
  it("reads every page of the follow-up list by household", async () => {
    const [first, ...rest] = LIST;
    if (first === undefined) throw new Error("expected a note");
    apiFetch.mockImplementation((path: string) => {
      if (!path.startsWith("/households/listed")) return Promise.resolve({ id: "s1" });
      const more = path.includes("offset=0");
      const entries = listedPage(more ? [first] : rest).data;
      return Promise.resolve({
        data: entries,
        pagination: { limit: 100, offset: 0, total: 3, hasMore: more },
      });
    });
    await followUp();
    expect(await picker().findByRole("status")).toHaveTextContent("3 of 3 households ticked");
    expect(
      apiFetch.mock.calls.filter(([path]) => String(path).startsWith("/households/listed")),
    ).toHaveLength(2);
  });

  it("sums up the session being built, its ticks grouped by block", async () => {
    const user = await followUp();
    const summary = screen.getByText("Visiting 3 of 3 households");
    const blocks = within(screen.getByRole("list", { name: "Households ticked, by block" }));
    expect(summary).toBeInTheDocument();
    expect(blocks.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Blk 123 · Test Ave#02-201, #05-123",
      "Blk 125 · Test Ave#01-01",
    ]);

    await user.click(picker().getByRole("checkbox", { name: "Blk 125 · #01-01" }));
    expect(screen.getByText("Visiting 2 of 3 households")).toBeInTheDocument();
    expect(blocks.getAllByRole("listitem")).toHaveLength(1);
  });

  it("keeps Create draft in the same block as the summary, so both stay in view together", async () => {
    await followUp();
    const summary = screen.getByText("Visiting 3 of 3 households");
    expect(summary.closest(".planner\\:sticky")).toContainElement(create());
  });

  it("does not sum up a door-to-door session, which picks nothing", async () => {
    await open();
    expect(screen.queryByText(/^Visiting/)).toBeNull();
  });

  it("does not create a draft when Enter is pressed in the search box or on a checkbox", async () => {
    const user = await followUp();
    await user.type(picker().getByRole("searchbox", { name: "Search households" }), "05{Enter}");
    picker().getByRole("checkbox", { name: "Blk 123 · #05-123" }).focus();
    await user.keyboard("{Enter}");
    picker().getByRole("checkbox", { name: "Overdue only" }).focus();
    await user.keyboard("{Enter}");
    expect(creates()).toEqual([]);
    // The name field still submits, as a form's does.
    await user.type(screen.getByLabelText("Name this session"), "{Enter}");
    await waitFor(() => {
      expect(creates()).toHaveLength(1);
    });
  });

  it("opens a household's history beside the list, and closes it again", async () => {
    const user = await followUp();
    await user.click(picker().getByRole("button", { name: "History for Blk 125 · #01-01" }));
    const panel = screen.getByRole("dialog", { name: "History of Blk 125 · #01-01" });
    expect(panel).toHaveAttribute("data-household", "h2");

    await user.click(within(panel).getByRole("button", { name: "Close panel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("reads the list again after a change in the panel, keeping the ticks, the sort and the panel", async () => {
    let reads = 0;
    server({
      list: () => {
        reads += 1;
        return Promise.resolve(page(LIST));
      },
    });
    const user = await followUp();
    await user.click(picker().getByRole("checkbox", { name: "Blk 125 · #01-01" }));
    await user.click(
      within(picker().getByRole("columnheader", { name: /Interest/ })).getByRole("button"),
    );
    await user.click(picker().getByRole("button", { name: "History for Blk 123 · #05-123" }));

    await user.click(screen.getByRole("button", { name: "Change" }));
    await waitFor(() => {
      expect(reads).toBe(2);
    });
    expect(picker().getByRole("status")).toHaveTextContent("2 of 3 households ticked");
    expect(picker().getByRole("columnheader", { name: /Interest/ })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    // Never the Loading line: the list was not cleared to be read.
    expect(create()).toBeEnabled();
  });

  it("keeps the list it has when the read after a change fails", async () => {
    let reads = 0;
    server({
      list: () => {
        reads += 1;
        return reads === 1 ? Promise.resolve(page(LIST)) : Promise.reject(new TypeError("offline"));
      },
    });
    const user = await followUp();
    await user.click(picker().getByRole("button", { name: "History for Blk 123 · #05-123" }));
    await user.click(screen.getByRole("button", { name: "Change" }));
    await waitFor(() => {
      expect(reads).toBe(2);
    });
    expect(picker().getByRole("status")).toHaveTextContent("3 of 3 households ticked");
    expect(create()).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("hands focus to the picker when the panel closes on a household that has left the list", async () => {
    server({
      list: rereadList(() =>
        Promise.resolve(page(LIST.filter((note) => note.householdId !== "h2"))),
      ),
    });
    const user = await followUp();
    await user.click(picker().getByRole("button", { name: "History for Blk 125 · #01-01" }));
    await user.click(screen.getByRole("button", { name: "Change" }));
    await waitFor(() => {
      expect(picker().queryByRole("button", { name: "History for Blk 125 · #01-01" })).toBeNull();
    });

    await user.click(screen.getByRole("button", { name: "Close panel" }));
    expect(screen.getByRole("group", { name: "Households to visit" })).toHaveFocus();
  });

  it("leaves focus to the panel's own return while the household is still listed", async () => {
    const user = await followUp();
    await user.click(picker().getByRole("button", { name: "History for Blk 125 · #01-01" }));
    await user.click(screen.getByRole("button", { name: "Close panel" }));
    expect(screen.getByRole("group", { name: "Households to visit" })).not.toHaveFocus();
  });

  it("keeps the History button that opened the panel when a change moves the first row", async () => {
    const dated = (due: Record<string, string>) =>
      page(LIST.map((note) => ({ ...note, dueDate: due[note.householdId] ?? null })));
    server({
      list: rereadList(() => Promise.resolve(dated({ h1: "2026-03-01", h3: "2026-02-01" }))),
    });
    // Read first with h1 due soonest.
    apiFetch.mockImplementationOnce(() =>
      Promise.resolve(dated({ h1: "2026-01-01", h3: "2026-02-01" })),
    );
    const user = await followUp();
    await user.click(
      within(picker().getByRole("columnheader", { name: /Due/ })).getByRole("button"),
    );
    const opener = picker().getByRole("button", { name: "History for Blk 123 · #05-123" });
    await user.click(opener);
    await user.click(screen.getByRole("button", { name: "Change" }));
    await waitFor(() => {
      // h3 is now due first, so the row that was first is no longer.
      const firstBox = picker().getAllByRole("checkbox", { name: /^Blk / })[0];
      expect(firstBox).toHaveAccessibleName("Blk 123 · #02-201");
    });
    expect(opener).toBeInTheDocument();
    expect(opener.isConnected).toBe(true);
  });
});
