import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ErasureRequests } from "@/components/admin/erasure-requests";
import type { ErasureRequest, ErasureRequestList, RetentionRun } from "@/generated/types.gen";
import { ApiRequestError } from "@/lib/api-client";
import type * as ApiClientModule from "@/lib/api-client";
import { eraseBy } from "@/lib/privacy/due";
import { formatDay } from "@/lib/history/dates";
import { focusDropped, pressByKey } from "../../../test/focus-dropped";
import { at, methodOf } from "../../../test/at";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof ApiClientModule>("@/lib/api-client");
  return { ...actual, apiFetch };
});

const AT = "2026-03-14T11:00:00.000Z";
const person = (id: string, name: string | null) => ({ id, name, image: null });

const unit = (
  id: string,
  unitNumber: string,
  over: Partial<ErasureRequest> = {},
): ErasureRequest => ({
  id,
  kind: "household",
  status: "open",
  household: {
    id: `h-${id}`,
    blockId: "b1",
    unitNumber,
    name: "Mr Tan",
    contact: null,
    religion: null,
    createdAt: AT,
    updatedAt: AT,
  },
  block: { id: "b1", name: "Blk 123", street: "Test Ave", postalCode: null, createdAt: AT },
  account: null,
  requestedAt: new Date().toISOString(),
  loggedBy: person("u1", "Alice"),
  loggedAt: AT,
  erasedAt: null,
  erasedBy: null,
  withdrawnAt: null,
  withdrawnBy: null,
  withdrawReason: null,
  ...over,
});

const account = (id: string, name: string | null, over: Partial<ErasureRequest> = {}) =>
  unit(id, "x", {
    kind: "account",
    household: null,
    block: null,
    account: person("u9", name),
    ...over,
  });

const RUN: RetentionRun = {
  ranAt: "2026-11-25T18:00:00.000Z",
  households: 1,
  accounts: 2,
  signIns: 0,
  more: false,
};

const list = (
  data: ErasureRequest[],
  over: Partial<ErasureRequestList> = {},
): ErasureRequestList => ({
  data,
  pagination: { limit: 50, offset: 0, total: data.length, hasMore: false },
  lastRetentionRun: RUN,
  ...over,
});

function serve(
  open: ErasureRequestList,
  erased: ErasureRequestList = list([]),
  withdrawn: ErasureRequestList = list([]),
) {
  apiFetch.mockImplementation((path: string, init?: RequestInit) => {
    if (init?.method === "POST") return Promise.resolve({});
    if (path.includes("status=withdrawn")) return Promise.resolve(withdrawn);
    return Promise.resolve(path.includes("status=erased") ? erased : open);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Erasure requests (#279)", () => {
  it("lists what waits, with who passed it on and when it must be done by", async () => {
    const asked = "2026-11-02T04:00:00.000Z";
    serve(list([unit("r1", "#05-123", { requestedAt: asked })]));
    render(<ErasureRequests />);

    const row = (await screen.findByText("#05-123")).closest("li") as HTMLElement;
    expect(row).toHaveTextContent("Blk 123");
    expect(row).toHaveTextContent(`Asked ${formatDay(asked)} · passed on by Alice`);
    expect(row).toHaveTextContent(`Erase by ${formatDay(eraseBy(asked))} (overdue)`);
    expect(row.querySelector(".text-danger")).not.toBeNull();
    expect(apiFetch).toHaveBeenCalledWith("/erasure-requests?status=open&limit=50");
  });

  it("does not call a request overdue before its day", async () => {
    serve(list([unit("r1", "#05-123")]));
    render(<ErasureRequests />);
    const row = (await screen.findByText("#05-123")).closest("li") as HTMLElement;
    expect(row).not.toHaveTextContent("(overdue)");
    expect(row.querySelector(".text-danger")).toBeNull();
  });

  it("names an account request by the member, 'Someone' when they have no name", async () => {
    serve(list([account("r1", "Ben"), account("r2", null)]));
    render(<ErasureRequests />);
    expect(await screen.findByText("Account: Ben")).toBeVisible();
    expect(screen.getByText("Account: Someone")).toBeVisible();
    expect(screen.getByRole("button", { name: "Erase the account of Ben" })).toBeVisible();
  });

  it("says nothing waits, and nothing was erased on request", async () => {
    serve(list([]));
    render(<ErasureRequests />);
    expect(await screen.findByText("No requests are waiting.")).toBeVisible();

    await userEvent.setup().click(screen.getByRole("tab", { name: "Erased" }));
    expect(await screen.findByText("Nothing has been erased on request.")).toBeVisible();
  });

  it("shows the erased ones for the record, by whom, with nothing left to press", async () => {
    serve(
      list([]),
      list([
        unit("r1", "#05-123", { status: "erased", erasedAt: AT, erasedBy: person("a1", "Admin") }),
        account("r2", null, { status: "erased", erasedAt: AT, erasedBy: null }),
      ]),
    );
    render(<ErasureRequests />);
    await userEvent.setup().click(await screen.findByRole("tab", { name: "Erased" }));

    const row = (await screen.findByText("#05-123")).closest("li") as HTMLElement;
    expect(row).toHaveTextContent(`Erased ${formatDay(AT)} by Admin`);
    expect(screen.getByText("Account: Someone").closest("li")).toHaveTextContent(
      "by the retention job",
    );
    expect(screen.queryByRole("button", { name: /^Erase/ })).toBeNull();
    expect(apiFetch).toHaveBeenCalledWith("/erasure-requests?status=erased&limit=50");
  });

  it("shows only the tab asked for last, though an earlier read answers after it", async () => {
    const user = userEvent.setup();
    let late: (value: unknown) => void = () => undefined;
    apiFetch.mockImplementation((path: string) =>
      path.includes("status=open")
        ? new Promise((resolve) => (late = resolve))
        : Promise.resolve(list([unit("r2", "#09-09", { status: "erased", erasedAt: AT })])),
    );
    render(<ErasureRequests />);
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledTimes(1);
    });
    await user.click(screen.getByRole("tab", { name: "Erased" }));
    expect(await screen.findByText("#09-09")).toBeVisible();

    late(list([unit("r1", "#01-01")]));
    await Promise.resolve();
    expect(screen.queryByText("#01-01")).toBeNull();
    expect(screen.getByRole("tab", { name: "Erased" })).toHaveAttribute("aria-selected", "true");
  });

  it("does not read again for the tab already open", async () => {
    serve(list([]));
    render(<ErasureRequests />);
    await screen.findByText("No requests are waiting.");
    await userEvent.setup().click(screen.getByRole("tab", { name: "Waiting" }));
    expect(apiFetch).toHaveBeenCalledOnce();
  });

  describe("erasing", () => {
    it("asks first, naming the unit, and then erases and reads again", async () => {
      const user = userEvent.setup();
      serve(list([unit("r1", "#05-123")]));
      render(<ErasureRequests />);
      await user.click(await screen.findByRole("button", { name: "Erase Blk 123 #05-123" }));

      const dialog = screen.getByRole("alertdialog", { name: "Erase Blk 123 #05-123?" });
      expect(dialog).toHaveTextContent("It cannot be undone.");
      expect(dialog).toHaveTextContent("Also delete any CSV export that holds this unit.");
      expect(apiFetch).not.toHaveBeenCalledWith(
        expect.stringContaining("/erase"),
        expect.anything(),
      );

      serve(list([]));
      await user.click(within(dialog).getByRole("button", { name: "Erase" }));
      await waitFor(() => {
        expect(apiFetch).toHaveBeenCalledWith(
          "/erasure-requests/r1/erase",
          expect.objectContaining({ method: "POST" }),
        );
      });
      expect(await screen.findByText("No requests are waiting.")).toBeVisible();
    });

    it("words an account's question for the account", async () => {
      const user = userEvent.setup();
      serve(list([account("r1", "Ben")]));
      render(<ErasureRequests />);
      await user.click(await screen.findByRole("button", { name: "Erase the account of Ben" }));
      expect(screen.getByRole("alertdialog")).toHaveTextContent(
        "Google link, password and sign-ins",
      );
      await user.click(screen.getByRole("button", { name: "Keep as it is" }));
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("says why it was refused in the row's place, as the request is gone when someone got there first", async () => {
      const user = userEvent.setup();
      serve(list([unit("r1", "#05-123")]));
      render(<ErasureRequests />);
      await user.click(await screen.findByRole("button", { name: "Erase Blk 123 #05-123" }));

      apiFetch.mockImplementation((path: string, init?: RequestInit) =>
        init?.method === "POST"
          ? Promise.reject(
              new ApiRequestError(409, {
                error: { code: "conflict", message: "That request has already been carried out." },
              }),
            )
          : Promise.resolve(list([])),
      );
      await user.click(screen.getByRole("button", { name: "Erase" }));

      // Its row leaves with the re-read, and a failure beside it would leave
      // with it: the words are said in its place (D-300-11).
      const line = await screen.findByRole("status");
      expect(line).toHaveTextContent("That request has already been carried out.");
      await waitFor(() => {
        expect(line).toHaveFocus();
      });
      expect(screen.queryByRole("alert")).toBeNull();
      // Read again: the list call after the refused POST.
      await waitFor(() => {
        expect(
          apiFetch.mock.calls.filter(([path]) => path === "/erasure-requests?status=open&limit=50"),
        ).toHaveLength(2);
      });
    });

    it("says a refusal that leaves the request open in its row, and returns focus to Erase…", async () => {
      const user = userEvent.setup();
      serve(list([unit("r1", "#05-123")]));
      render(<ErasureRequests />);
      await user.click(await screen.findByRole("button", { name: "Erase Blk 123 #05-123" }));

      apiFetch.mockImplementation((path: string, init?: RequestInit) =>
        init?.method === "POST"
          ? Promise.reject(
              new ApiRequestError(409, {
                error: { code: "conflict", message: "You cannot erase your own account." },
              }),
            )
          : Promise.resolve(list([unit("r1", "#05-123")])),
      );
      await user.click(screen.getByRole("button", { name: "Erase" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "You cannot erase your own account.",
      );
      expect(screen.queryByRole("status")).toBeNull();
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Erase Blk 123 #05-123" })).toHaveFocus();
      });
    });

    /* A 409 whose re-read the test holds, then answers with the request kept or gone. */
    async function refusedWithHeldReread() {
      const user = userEvent.setup();
      serve(list([unit("r1", "#05-123")]));
      render(<ErasureRequests />);
      await user.click(await screen.findByRole("button", { name: "Erase Blk 123 #05-123" }));
      let reread: (value: ErasureRequestList) => void = () => undefined;
      apiFetch.mockImplementation((_path: string, init?: RequestInit) =>
        init?.method === "POST"
          ? Promise.reject(
              new ApiRequestError(409, {
                error: { code: "conflict", message: "You cannot erase your own account." },
              }),
            )
          : new Promise((resolve) => {
              reread = resolve;
            }),
      );
      await user.click(screen.getByRole("button", { name: "Erase" }));
      await waitFor(() => {
        expect(apiFetch).toHaveBeenCalledTimes(3);
      });
      return (answer: ErasureRequestList) => {
        act(() => {
          reread(answer);
        });
      };
    }

    it("shows no alert for a 409 while its re-read is out, so a row that goes does not flash one", async () => {
      const answer = await refusedWithHeldReread();
      expect(screen.queryByRole("alert")).toBeNull();
      answer(list([]));
      expect(await screen.findByRole("status")).toHaveTextContent(
        "You cannot erase your own account.",
      );
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("shows the 409 in the row, as an alert and no sentence, once the re-read kept it", async () => {
      const answer = await refusedWithHeldReread();
      answer(list([unit("r1", "#05-123")]));
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "You cannot erase your own account.",
      );
      expect(screen.queryByRole("status")).toBeNull();
      // The confirm closed on a disabled Erase…: focus is given back once it is enabled.
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Erase Blk 123 #05-123" })).toHaveFocus();
      });
    });

    it("says to try again for a failure that is not a refusal, without reading again", async () => {
      const user = userEvent.setup();
      serve(list([unit("r1", "#05-123")]));
      render(<ErasureRequests />);
      await user.click(await screen.findByRole("button", { name: "Erase Blk 123 #05-123" }));
      apiFetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await user.click(screen.getByRole("button", { name: "Erase" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("Could not erase that.");
      expect(apiFetch).toHaveBeenCalledTimes(2);
    });
  });

  describe("withdrawing (#282)", () => {
    const WITHDRAWN = {
      status: "withdrawn",
      withdrawnAt: AT,
      withdrawnBy: person("a1", "Admin"),
      withdrawReason: "changed_mind",
    } as const;

    it("has three tabs, Waiting, Erased and Withdrawn", async () => {
      serve(list([]));
      render(<ErasureRequests />);
      await screen.findByText("No requests are waiting.");
      expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
        "Waiting",
        "Erased",
        "Withdrawn",
      ]);
    });

    it("offers Withdraw… on a waiting row only, which opens the sheet", async () => {
      const user = userEvent.setup();
      serve(list([unit("r1", "#05-123")]));
      render(<ErasureRequests />);
      await user.click(
        await screen.findByRole("button", { name: "Withdraw the request for Blk 123 #05-123" }),
      );
      expect(
        screen.getByRole("dialog", { name: /Withdraw the request for Blk 123 #05-123/ }),
      ).toBeVisible();
      expect(screen.getByRole("button", { name: "Withdraw request" })).toBeDisabled();
    });

    it("lists the withdrawn ones with who, when and why, and nothing to press", async () => {
      serve(
        list([]),
        list([]),
        list([
          unit("r1", "#05-123", WITHDRAWN),
          account("r2", "Ben", {
            ...WITHDRAWN,
            withdrawnBy: person("a2", null),
            withdrawReason: "mistake",
          }),
        ]),
      );
      render(<ErasureRequests />);
      await userEvent.setup().click(await screen.findByRole("tab", { name: "Withdrawn" }));

      const row = (await screen.findByText("#05-123")).closest("li") as HTMLElement;
      expect(row).toHaveTextContent(
        `Withdrawn ${formatDay(AT)} by Admin · They changed their mind`,
      );
      expect(screen.getByText("Account: Ben").closest("li")).toHaveTextContent(
        `Withdrawn ${formatDay(AT)} by Someone · Logged by mistake`,
      );
      expect(screen.queryByRole("button", { name: /Withdraw|Erase/ })).toBeNull();
      expect(row).not.toHaveTextContent("Erase by");
      expect(row).not.toHaveTextContent("(overdue)");
      expect(row.querySelector(".text-danger")).toBeNull();
      expect(apiFetch).toHaveBeenCalledWith("/erasure-requests?status=withdrawn&limit=50");
    });

    it("says nothing has been withdrawn", async () => {
      serve(list([]));
      render(<ErasureRequests />);
      await userEvent.setup().click(await screen.findByRole("tab", { name: "Withdrawn" }));
      expect(await screen.findByText("No request has been withdrawn.")).toBeVisible();
    });

    it("withdraws, removes the row and says nothing was erased, until the tab changes", async () => {
      const user = userEvent.setup();
      serve(list([unit("r1", "#05-123")]));
      render(<ErasureRequests />);
      await user.click(
        await screen.findByRole("button", { name: "Withdraw the request for Blk 123 #05-123" }),
      );
      await user.click(screen.getByRole("radio", { name: /Logged by mistake/ }));

      serve(list([]));
      await user.click(screen.getByRole("button", { name: "Withdraw request" }));

      expect(await screen.findByRole("status")).toHaveTextContent("Withdrawn. Nothing was erased.");
      expect(apiFetch).toHaveBeenCalledWith("/erasure-requests/r1/withdraw", {
        method: "POST",
        body: JSON.stringify({ reason: "mistake" }),
      });
      expect(await screen.findByText("No requests are waiting.")).toBeVisible();
      expect(screen.queryByText("#05-123")).toBeNull();

      await user.click(screen.getByRole("tab", { name: "Erased" }));
      expect(screen.queryByRole("status")).toBeNull();
    });

    it("drops the notice when the admin then erases another request", async () => {
      const user = userEvent.setup();
      serve(list([unit("r1", "#05-123"), unit("r2", "#09-09")]));
      render(<ErasureRequests />);
      await user.click(
        await screen.findByRole("button", { name: "Withdraw the request for Blk 123 #05-123" }),
      );
      await user.click(screen.getByRole("radio", { name: /Logged by mistake/ }));
      serve(list([unit("r2", "#09-09")]));
      await user.click(screen.getByRole("button", { name: "Withdraw request" }));
      expect(await screen.findByRole("status")).toBeVisible();

      await user.click(await screen.findByRole("button", { name: "Erase Blk 123 #09-09" }));
      expect(screen.queryByRole("status")).toBeNull();
    });

    it("announces a second withdrawal again", async () => {
      const user = userEvent.setup();
      serve(list([unit("r1", "#05-123"), unit("r2", "#09-09")]));
      render(<ErasureRequests />);
      const withdraw = async (name: string, rest: ErasureRequest[]) => {
        await user.click(await screen.findByRole("button", { name }));
        await user.click(screen.getByRole("radio", { name: /Logged by mistake/ }));
        serve(list(rest));
        await user.click(screen.getByRole("button", { name: "Withdraw request" }));
        return screen.findByRole("status");
      };
      const first = await withdraw("Withdraw the request for Blk 123 #05-123", [
        unit("r2", "#09-09"),
      ]);
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
      const second = await withdraw("Withdraw the request for Blk 123 #09-09", []);
      expect(second).toHaveTextContent("Withdrawn. Nothing was erased.");
      expect(second).not.toBe(first);
    });

    it("closes the sheet without a call, and reads the list again after a conflict", async () => {
      const user = userEvent.setup();
      serve(list([unit("r1", "#05-123")]));
      render(<ErasureRequests />);
      await user.click(
        await screen.findByRole("button", { name: "Withdraw the request for Blk 123 #05-123" }),
      );
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
      expect(apiFetch).toHaveBeenCalledTimes(1);

      await user.click(screen.getByRole("button", { name: /Withdraw the request for/ }));
      await user.click(screen.getByRole("radio", { name: /changed their mind/ }));
      apiFetch.mockImplementation((_path: string, init?: RequestInit) =>
        init?.method === "POST"
          ? Promise.reject(
              new ApiRequestError(409, {
                error: { code: "conflict", message: "That request has been withdrawn." },
              }),
            )
          : Promise.resolve(list([])),
      );
      await user.click(screen.getByRole("button", { name: "Withdraw request" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "That request has been withdrawn.",
      );
      expect(await screen.findByText("No requests are waiting.")).toBeVisible();
    });
  });

  /* A request that leaves its tab after a change made from it is replaced,
     where it was, by a sentence that takes focus (#300). */
  describe("a request that leaves the list (#300)", () => {
    const three = [unit("r1", "#05-11"), unit("r2", "#05-22"), unit("r3", "#05-33")];

    /* The change is answered at once; the re-read after it waits. */
    function serveChange(
      after: ErasureRequest[],
      change: (path: string) => Promise<unknown> = () => Promise.resolve({}),
    ) {
      let release: (value: ErasureRequestList) => void = () => undefined;
      let changed = false;
      apiFetch.mockImplementation((path: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          changed = true;
          return change(path);
        }
        if (!changed) return Promise.resolve(list(three));
        return new Promise((resolve) => {
          release = resolve;
        });
      });
      return () => {
        release(list(after));
      };
    }

    const withdrawing = async (
      user: ReturnType<typeof userEvent.setup>,
      subject: string,
      byKey = true,
    ) => {
      const opener = await screen.findByRole("button", {
        name: `Withdraw the request for ${subject}`,
      });
      if (byKey) await pressByKey(user, opener);
      else fireEvent.click(opener);
      await user.click(screen.getByRole("radio", { name: /Logged by mistake/ }));
      return opener;
    };

    function between(line: HTMLElement, before: string, after: string | null) {
      const item = line.closest("li");
      expect(item?.previousElementSibling).toHaveTextContent(before);
      if (after === null) expect(item?.nextElementSibling).toBeNull();
      else expect(item?.nextElementSibling).toHaveTextContent(after);
    }

    it("Withdraw ends on its sentence in the row's place, after the sheet gave focus back", async () => {
      const user = userEvent.setup();
      const reread = serveChange([at(three, 0), at(three, 2)]);
      render(<ErasureRequests />);
      const opener = await withdrawing(user, "Blk 123 #05-22");
      await user.click(screen.getByRole("button", { name: "Withdraw request" }));

      // The premise: the sheet closed while the row was still there.
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
      await waitFor(() => {
        expect(opener).toHaveFocus();
      });

      reread();
      const line = await screen.findByText("Withdrawn. Nothing was erased.");
      expect(line).toHaveFocus();
      expect(line).toHaveAttribute("role", "status");
      expect(line).toHaveClass("notice-info");
      between(line, "#05-11", "#05-33");
      // In the list, in view with the row it replaced, not above it.
      expect(line.closest("ul")).not.toBeNull();

      await user.keyboard("{Enter}");
      expect(apiFetch.mock.calls.filter((call) => methodOf(call) === "POST")).toHaveLength(1);
      await user.tab();
      expect(screen.getByRole("button", { name: "Erase Blk 123 #05-33" })).toHaveFocus();
    });

    it("goes last for the last row, and above the empty line for the only one", async () => {
      const user = userEvent.setup();
      const reread = serveChange([at(three, 0), at(three, 1)]);
      render(<ErasureRequests />);
      await withdrawing(user, "Blk 123 #05-33");
      await user.click(screen.getByRole("button", { name: "Withdraw request" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
      reread();
      between(await screen.findByText("Withdrawn. Nothing was erased."), "#05-22", null);
    });

    it("is drawn above the empty line when the last request goes", async () => {
      const user = userEvent.setup();
      let release: (value: ErasureRequestList) => void = () => undefined;
      let changed = false;
      apiFetch.mockImplementation((_path: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          changed = true;
          return Promise.resolve({});
        }
        return changed
          ? new Promise((resolve) => {
              release = resolve;
            })
          : Promise.resolve(list([unit("r1", "#05-11")]));
      });
      render(<ErasureRequests />);
      await withdrawing(user, "Blk 123 #05-11");
      await user.click(screen.getByRole("button", { name: "Withdraw request" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
      release(list([]));
      const line = await screen.findByText("Withdrawn. Nothing was erased.");
      expect(line).toHaveFocus();
      expect(line.parentElement?.nextElementSibling).toHaveTextContent("No requests are waiting.");
    });

    it("takes focus, and moves nothing, after a tap, which noted no control, and draws the sentence in place", async () => {
      const user = userEvent.setup();
      const reread = serveChange([at(three, 0), at(three, 2)]);
      render(<ErasureRequests />);
      await withdrawing(user, "Blk 123 #05-22", false);
      await user.click(screen.getByRole("button", { name: "Withdraw request" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
      reread();
      const line = await screen.findByText("Withdrawn. Nothing was erased.");
      between(line, "#05-11", "#05-33");
      // D-350-1: the confirm opened from the row took focus and owes it back, tap or key.
      expect(line).toHaveFocus();
    });

    it("Erase… ends on Erased. in the row's place, after the confirm gave focus back", async () => {
      const user = userEvent.setup();
      const reread = serveChange([at(three, 0), at(three, 1)]);
      render(<ErasureRequests />);
      const opener = await screen.findByRole("button", { name: "Erase Blk 123 #05-33" });
      await pressByKey(user, opener);
      await user.click(
        within(screen.getByRole("alertdialog")).getByRole("button", { name: "Erase" }),
      );
      await waitFor(() => {
        expect(screen.queryByRole("alertdialog")).toBeNull();
      });
      // Erase… is disabled while the erasure is read back, so focus is on the page.
      await focusDropped();
      expect(opener).toBeDisabled();

      reread();
      const line = await screen.findByText("Erased.");
      expect(line).toHaveFocus();
      between(line, "#05-22", null);
    });

    it("Cancel on Withdraw… with an earlier sentence showing returns to Withdraw…", async () => {
      const user = userEvent.setup();
      const reread = serveChange([at(three, 0), at(three, 2)]);
      render(<ErasureRequests />);
      await withdrawing(user, "Blk 123 #05-22");
      await user.click(screen.getByRole("button", { name: "Withdraw request" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
      reread();
      await screen.findByText("Withdrawn. Nothing was erased.");

      const other = screen.getByRole("button", { name: "Withdraw the request for Blk 123 #05-33" });
      await pressByKey(user, other);
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      await waitFor(() => {
        expect(other).toHaveFocus();
      });
      expect(screen.queryByText("Withdrawn. Nothing was erased.")).not.toBeInTheDocument();
    });

    it.each([
      ["by key", true],
      ["by tap", false],
    ])(
      "a 409 on Withdraw says it in the row's place, and Cancel ends there, %s",
      async (_how, byKey) => {
        const user = userEvent.setup();
        const reread = serveChange([at(three, 0), at(three, 2)], () =>
          Promise.reject(
            new ApiRequestError(409, {
              error: { code: "conflict", message: "That request has already been carried out." },
            }),
          ),
        );
        render(<ErasureRequests />);
        await withdrawing(user, "Blk 123 #05-22", byKey);
        await user.click(screen.getByRole("button", { name: "Withdraw request" }));
        const sheet = within(await screen.findByRole("dialog"));
        expect(await sheet.findByRole("alert")).toHaveTextContent(
          "That request has already been carried out.",
        );
        reread();
        const line = await screen.findByRole("status");
        expect(line).toHaveTextContent("That request has already been carried out.");

        await user.click(sheet.getByRole("button", { name: "Cancel" }));
        await waitFor(() => {
          expect(screen.queryByRole("dialog")).toBeNull();
        });
        expect(line).toHaveFocus();
      },
    );

    it("goes when the tab changes", async () => {
      const user = userEvent.setup();
      const reread = serveChange([at(three, 0), at(three, 2)]);
      render(<ErasureRequests />);
      await withdrawing(user, "Blk 123 #05-22");
      await user.click(screen.getByRole("button", { name: "Withdraw request" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
      reread();
      await screen.findByText("Withdrawn. Nothing was erased.");
      await user.click(screen.getByRole("tab", { name: "Erased" }));
      expect(screen.queryByText("Withdrawn. Nothing was erased.")).toBeNull();
    });
  });

  describe("the list failing", () => {
    it("says so, and tries again", async () => {
      const user = userEvent.setup();
      apiFetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      render(<ErasureRequests />);
      expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the requests.");

      serve(list([]));
      await user.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByText("No requests are waiting.")).toBeVisible();
    });

    it("says the server's sentence for a refusal", async () => {
      apiFetch.mockRejectedValueOnce(
        new ApiRequestError(403, { error: { code: "forbidden", message: "Admins only." } }),
      );
      render(<ErasureRequests />);
      expect(await screen.findByRole("alert")).toHaveTextContent("Admins only.");
    });

    it("drops a failure that an older read lands after a newer answer", async () => {
      const user = userEvent.setup();
      let reject: (error: unknown) => void = () => undefined;
      apiFetch.mockImplementation((path: string) =>
        path.includes("status=open")
          ? new Promise((_resolve, fail) => (reject = fail))
          : Promise.resolve(list([unit("r2", "#09-09", { status: "erased", erasedAt: AT })])),
      );
      render(<ErasureRequests />);
      await waitFor(() => {
        expect(apiFetch).toHaveBeenCalledTimes(1);
      });
      await user.click(screen.getByRole("tab", { name: "Erased" }));
      await screen.findByText("#09-09");
      reject(new TypeError("Failed to fetch"));
      await Promise.resolve();
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });

  describe("the footer", () => {
    it("says when retention last ran, and what it did", async () => {
      serve(list([]));
      render(<ErasureRequests />);
      expect(
        await screen.findByText(
          `Retention last ran ${formatDay(RUN.ranAt)}: 1 household, 2 accounts, 0 sign-ins.`,
        ),
      ).toBeVisible();
    });

    it("says one of each without a plural", async () => {
      serve(list([], { lastRetentionRun: { ...RUN, households: 2, accounts: 1, signIns: 1 } }));
      render(<ErasureRequests />);
      expect(await screen.findByText(/2 households, 1 account, 1 sign-in\./)).toBeVisible();
    });

    it("warns when it has never run", async () => {
      serve(list([], { lastRetentionRun: null }));
      render(<ErasureRequests />);
      expect(await screen.findByText(/Retention has never run/)).toBeVisible();
    });

    it("says when only some of a long list is shown", async () => {
      serve(
        list([unit("r1", "#05-123")], {
          pagination: { limit: 50, offset: 0, total: 80, hasMore: true },
        }),
      );
      render(<ErasureRequests />);
      expect(await screen.findByText(/The first 1 of 80 are shown\./)).toBeVisible();
    });
  });
});
