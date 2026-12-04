"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { UnitNumber } from "@/components/ui/unit-number";
import { WithdrawRequestSheet } from "@/components/admin/withdraw-request-sheet";
import { LeftLine, withLeftLine } from "@/components/ui/left-line";
import { ConfirmDialog, SheetPresence } from "@/components/ui/sheet";
import type {
  ErasureRequest,
  ErasureRequestList,
  ErasureRequestStatus,
} from "@/generated/types.gen";
import { ApiRequestError, apiFetch } from "@/lib/api-client";
import { failureLine } from "@/lib/failure-line";
import { formatDay } from "@/lib/history/dates";
import { useLeftRow } from "@/lib/hooks/use-left-row";
import { leftRowAttr } from "@/lib/lists/left-row";
import { eraseBy, isErasureOverdue } from "@/lib/privacy/due";
import { closedLine } from "@/lib/privacy/closed-line";
import { displayName } from "@/lib/teams/team-ui";

const PAGE_SIZE = 50;

type Tab = ErasureRequestStatus;

type State =
  | { status: "loading" }
  | { status: "ready"; list: ErasureRequestList }
  | { status: "error"; message: string };

const TABS: readonly { id: Tab; label: string }[] = [
  { id: "open", label: "Waiting" },
  { id: "erased", label: "Erased" },
  { id: "withdrawn", label: "Withdrawn" },
];

const EMPTY: Record<Tab, string> = {
  open: "No requests are waiting.",
  erased: "Nothing has been erased on request.",
  withdrawn: "No request has been withdrawn.",
};

function subject(request: ErasureRequest) {
  if (request.household !== null && request.block !== null) {
    return (
      <>
        <span className="block text-caption text-foreground-muted">{request.block.name}</span>
        <span className="block text-body font-semibold tabular-nums">
          <UnitNumber value={request.household.unitNumber} />
        </span>
      </>
    );
  }
  return (
    <span className="block text-body font-semibold break-words">
      Account: {displayName(request.account?.name ?? null)}
    </span>
  );
}

/* What the confirmation names: never the household's own name, which may already be gone. */
function called(request: ErasureRequest): string {
  return request.household !== null && request.block !== null
    ? `${request.block.name} ${request.household.unitNumber}`
    : `the account of ${displayName(request.account?.name ?? null)}`;
}

function retentionLine(list: ErasureRequestList): string {
  const run = list.lastRetentionRun;
  if (run === null) {
    return "Retention has never run. Nothing is being erased when its period ends: check the daily job.";
  }
  const households = run.households === 1 ? "1 household" : `${String(run.households)} households`;
  const accounts = run.accounts === 1 ? "1 account" : `${String(run.accounts)} accounts`;
  const signIns = run.signIns === 1 ? "1 sign-in" : `${String(run.signIns)} sign-ins`;
  return `Retention last ran ${formatDay(run.ranAt)}: ${households}, ${accounts}, ${signIns}.`;
}

/*
 * Requests to erase data (#279): waiting, oldest first, each with the date it
 * must be carried out by, and the erased and withdrawn ones for the record
 * (#282). Erasing asks first, since it cannot be undone; withdrawing asks
 * why. A footer says when the retention job last ran, or warns that it never
 * has, so a job that was never set up shows.
 */
export function ErasureRequests() {
  const [tab, setTab] = useState<Tab>("open");
  const [state, setState] = useState<State>({ status: "loading" });
  const [now] = useState(() => new Date());
  /* With where the row was, for the sentence that replaces it. */
  const [erasing, setErasing] = useState<{ request: ErasureRequest; at: number } | null>(null);
  const [withdrawing, setWithdrawing] = useState<{ request: ErasureRequest; at: number } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ at: string; message: string } | null>(null);
  const failureBlock = useRef<HTMLDivElement>(null);
  /* A request that leaves its tab is replaced by what happened, where it was
     (D-300-2); a 409 says so there too (D-300-11). */
  const left = useLeftRow();
  const { notePress, giveBack } = left;
  /* Only the newest read is drawn: switching tabs while one is out must not
     let its answer land under the other tab (D-28-7). */
  const reads = useRef(0);

  /* The ids it drew, or null when nothing was drawn from this read. */
  const { landed, failed } = left;
  const load = useCallback(
    async (which: Tab): Promise<readonly string[] | null> => {
      reads.current += 1;
      const read = reads.current;
      try {
        const list = await apiFetch<ErasureRequestList>(
          `/erasure-requests?status=${which}&limit=${String(PAGE_SIZE)}`,
        );
        if (read !== reads.current) return null;
        setState({ status: "ready", list });
        const ids = list.data.map((request) => request.id);
        landed(which, ids);
        return ids;
      } catch (error) {
        if (read === reads.current) {
          failed();
          setState({
            status: "error",
            message: failureLine(error, "Could not load the requests."),
          });
        }
        return null;
      }
    },
    [landed, failed],
  );

  useEffect(() => {
    const timer = setTimeout(() => void load(tab), 0);
    return () => {
      clearTimeout(timer);
    };
  }, [load, tab]);

  useLayoutEffect(() => {
    if (failure !== null) failureBlock.current?.scrollIntoView({ block: "nearest" });
  }, [failure]);

  async function erase(request: ErasureRequest, at: number): Promise<void> {
    setFailure(null);
    setBusy(true);
    try {
      await apiFetch(`/erasure-requests/${request.id}/erase`, { method: "POST" });
      left.leave({ list: tab, id: request.id, at }, "Erased.");
      setErasing(null);
      await load(tab);
    } catch (error) {
      setErasing(null);
      const message = failureLine(error, "Could not erase that.");
      /* Another admin got there first, or the retention job: the request is
         gone from this tab, so its row says so rather than a failure that
         would leave with it. A 409 that keeps the row open (your own account,
         the last admin) is shown in it, where the member pressed. */
      if (error instanceof ApiRequestError && error.status === 409) {
        left.leave({ list: tab, id: request.id, at }, message);
        const drawn = await load(tab);
        /* Said in its place when the row goes; kept in the row, as an alert,
           only when it stays, so a row that goes shows no flash of danger. */
        if (drawn?.includes(request.id) === true) {
          setFailure({ at: request.id, message });
          /* The confirm has closed on a disabled Erase; this is the outcome. */
          giveBack();
        }
      } else {
        setFailure({ at: request.id, message });
        giveBack();
      }
    } finally {
      setBusy(false);
    }
  }

  const list = state.status === "ready" ? state.list : null;
  const gone = left.placed(
    tab,
    (list?.data ?? []).map((request) => request.id),
  );

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Requests" className="flex flex-wrap gap-2">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => {
              if (tab !== id) {
                setState({ status: "loading" });
                left.clear();
                setTab(id);
              }
            }}
            className={`${tab === id ? "btn-primary" : "btn-secondary"} min-h-11 flex-1 rounded-lg px-3 text-body font-medium`}
          >
            {label}
          </button>
        ))}
      </div>

      {state.status === "loading" ? (
        <p className="text-body text-foreground-muted">Loading…</p>
      ) : state.status === "error" ? (
        <div role="alert" className="rounded-xl border border-border bg-surface-muted p-4">
          <p className="text-body">{state.message}</p>
          <button
            type="button"
            onClick={() => void load(tab)}
            className="mt-3 min-h-11 btn-primary rounded-lg px-4 text-body font-medium"
          >
            Try again
          </button>
        </div>
      ) : state.list.data.length === 0 ? (
        <>
          {gone === null ? null : <LeftLine rows={left} left={gone.left} as="div" tone="info" />}
          <p className="text-body text-foreground-muted">{EMPTY[tab]}</p>
        </>
      ) : (
        <ul className="space-y-2">
          {withLeftLine(
            state.list.data,
            gone,
            (request) => request.id,
            (request, index) => {
              const due = eraseBy(request.requestedAt);
              const open = request.status === "open";
              const overdue = open && isErasureOverdue(due, now);
              const failed = failure?.at === request.id;
              return (
                <li
                  {...leftRowAttr(tab, request.id)}
                  className="rounded-xl border border-border bg-surface p-4"
                >
                  {subject(request)}
                  <p className="mt-1 text-caption text-foreground-muted">
                    Asked {formatDay(request.requestedAt)} · passed on by{" "}
                    {displayName(request.loggedBy.name)}
                  </p>
                  {open ? (
                    <p
                      className={`text-caption ${overdue ? "font-semibold text-danger" : "text-foreground-muted"}`}
                    >
                      Erase by {formatDay(due)}
                      {overdue ? " (overdue)" : ""}
                    </p>
                  ) : (
                    <p className="text-caption text-foreground-muted">{closedLine(request)}</p>
                  )}
                  {open ? (
                    <div
                      ref={failed ? failureBlock : null}
                      className="mt-3 scroll-clear-nav space-y-3"
                    >
                      {failed ? (
                        <p role="alert" className="notice-danger">
                          {failure.message}
                        </p>
                      ) : null}
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`Erase ${called(request)}`}
                        onClick={() => {
                          notePress();
                          left.clear();
                          setErasing({ request, at: index });
                        }}
                        className="min-h-11 w-full btn-danger-outline rounded-lg px-3 text-body font-medium"
                      >
                        Erase…
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`Withdraw the request for ${called(request)}`}
                        onClick={() => {
                          notePress();
                          left.clear();
                          setWithdrawing({ request, at: index });
                        }}
                        className="min-h-11 w-full btn-secondary rounded-lg px-3 text-body font-medium"
                      >
                        Withdraw…
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            },
            (sentence) => (
              <LeftLine rows={left} left={sentence} tone="info" />
            ),
          )}
        </ul>
      )}

      {list === null ? null : (
        <p className="scroll-clear-nav text-caption text-foreground-muted">
          {list.pagination.hasMore
            ? `The first ${String(list.data.length)} of ${String(list.pagination.total)} are shown. `
            : ""}
          {retentionLine(list)}
        </p>
      )}

      <SheetPresence>
        {withdrawing === null ? null : (
          <WithdrawRequestSheet
            request={withdrawing.request}
            subject={called(withdrawing.request)}
            returnFocus={left.line}
            onClose={() => {
              setWithdrawing(null);
            }}
            onDone={() => {
              left.leave(
                { list: tab, id: withdrawing.request.id, at: withdrawing.at },
                "Withdrawn. Nothing was erased.",
              );
              setWithdrawing(null);
              void load(tab);
            }}
            onConflict={(message) => {
              left.leave({ list: tab, id: withdrawing.request.id, at: withdrawing.at }, message);
              void load(tab);
            }}
          />
        )}
      </SheetPresence>

      <SheetPresence>
        {erasing === null ? null : (
          <ConfirmDialog
            title={`Erase ${called(erasing.request)}?`}
            detail={
              erasing.request.household === null
                ? "This deletes their name, email, Google link, password and sign-ins, and signs them out. What they recorded stays, under no name. It cannot be undone."
                : "This deletes the name, contact, religion, every visit and every follow-up note. The unit stays. It cannot be undone. Also delete any CSV export that holds this unit."
            }
            confirmLabel="Erase"
            busy={busy}
            returnFocus={left.line}
            onConfirm={() => void erase(erasing.request, erasing.at)}
            onCancel={() => {
              setErasing(null);
            }}
          />
        )}
      </SheetPresence>
    </div>
  );
}
