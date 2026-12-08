"use client";

import { BusyLabel } from "@/components/ui/busy-label";
import Link from "next/link";
import { startTransition, useEffect, useRef, useState } from "react";
import { HouseholdHistorySheet } from "@/components/households/household-history-sheet";
import { HouseholdPicker } from "@/components/sessions/household-picker";
import { PickedCount, PickedList } from "@/components/sessions/picked-summary";
import { SheetPresence } from "@/components/ui/sheet";
import type { OutingSession, SessionKind } from "@/generated/types.gen";
import { ApiRequestError, apiFetch } from "@/lib/api-client";
import { failureLine } from "@/lib/failure-line";
import { loadAllListedHouseholds } from "@/lib/follow-ups/listed";
import { type PlanRow, toPlanRows } from "@/lib/follow-ups/plan";
import { useFailureInView } from "@/lib/hooks/use-failure-in-view";
import { usePressFocus } from "@/lib/hooks/use-press-focus";
import { type ListLoad, createBlocker } from "@/lib/follow-ups/pick";
import { SESSION_KINDS } from "@/lib/session/sessions";

const PLACEHOLDER: Record<SessionKind, string> = {
  regular: "Saturday morning, Blk 123",
  follow_up: "Follow-up visits, Saturday",
};

const EMPTY_LIST = "Add households to the follow-up list first.";

type Listed = { load: Exclude<ListLoad, "ready"> } | { load: "ready"; rows: PlanRow[] };

/*
 * Creates the session as a draft. A door-to-door session's blocks are
 * attached afterwards on the detail screen, so the admin is not asked to
 * decide everything before the thing exists. A follow-up session is created
 * with the households it goes back to, at least one: everything on the
 * follow-up list starts ticked, and the admin unticks what this session will
 * not visit. Its kind is chosen here, once: a follow-up session changes who
 * may record where, so it is never switched under members mid-session.
 */
export function CreateSessionForm({ onCreated }: { onCreated: (session: OutingSession) => void }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<SessionKind>("regular");
  const [listed, setListed] = useState<Listed>({ load: "loading" });
  /* What the admin unticked, so a household newly on the list, or read
     again after a refusal, starts ticked like the rest. */
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  /* The household whose history is open beside the planner. */
  const [viewing, setViewing] = useState<PlanRow | null>(null);
  /* Where focus goes when the panel closes on a household that has left the
     list, so its History button is gone: the picker, not the page's body. The
     panel's own return to the button that opened it is used otherwise. */
  const pickerRef = useRef<HTMLFieldSetElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  /* Where focus goes once a created draft has closed the form it was pressed in. */
  const opener = useRef<HTMLButtonElement>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  /* A retry and a reload after a refusal can overlap; the newest answer wins. */
  const generation = useRef(0);
  /* Create draft is disabled while it saves, and after a refusal that reads
     the list again until that lands. Focus goes back to it then, not before:
     a disabled button cannot take it. */
  const { notePress, giveBack } = usePressFocus();
  /* After a refusal for a household that left the list: Create draft waits
     for the list to be read again, with the rows still on screen (D-221-15). */
  const [rereading, setRereading] = useState<"reading" | "failed" | null>(null);
  /* Counts the lists read again after a refusal, as each is drawn: the
     households come back above Create draft and push its failure down, so
     it is brought into view again, as on Sessions (D-226-4). */
  const [reread, setReread] = useState(0);
  const actions = useFailureInView<HTMLDivElement>(failure, reread);

  /* The answer lands as a transition, as the block screen's do (#155): WebKit
     can run it inside the input event of text landing in the name, and set
     urgently it drew the form again with the name still empty, over what was
     typed (#171). A transition is drawn after the event. A refusal that waited
     for it is drawn inside it, or it would meet a button still disabled
     (D-221-6). */
  /* "quiet" and "refusal" read again without clearing the list, so what an
     admin has sorted, filtered and has open stays as it is (D-283-18). */
  async function loadList(mode: "initial" | "quiet" | "refusal" = "initial"): Promise<void> {
    const mine = ++generation.current;
    if (mode === "initial") setListed({ load: "loading" });
    let answer: Listed;
    try {
      answer = { load: "ready", rows: toPlanRows(await loadAllListedHouseholds(), new Date()) };
    } catch {
      answer = { load: "error" };
    }
    if (mine !== generation.current) return;
    if (mode === "initial") {
      startTransition(() => {
        setListed(answer);
      });
      return;
    }
    /* A read that fails keeps what is shown; after a refusal Create draft
       stays disabled with a Try again (D-221-15). */
    if (answer.load === "error") {
      setRereading((now) => (now === "reading" ? "failed" : now));
      return;
    }
    startTransition(() => {
      setListed(answer);
      setRereading(null);
      if (mode === "refusal") {
        setReread((count) => count + 1);
        giveBack();
      }
    });
  }

  function rereadAfterRefusal(): void {
    setRereading("reading");
    void loadList("refusal");
  }

  const stillListed =
    viewing !== null && listed.load === "ready"
      ? listed.rows.some((row) => row.householdId === viewing.householdId)
      : true;
  useEffect(() => {
    returnTo.current = stillListed ? null : pickerRef.current;
  }, [stillListed]);

  const rows = listed.load === "ready" ? listed.rows : [];
  const available = rows.map((row) => row.householdId);
  const ticked = new Set(available.filter((id) => !unticked.has(id)));
  const listEmpty = listed.load === "ready" && available.length === 0;
  const blocker =
    rereading === "reading"
      ? "Loading the follow-up list…"
      : rereading === "failed"
        ? "Could not load the follow-up list."
        : createBlocker(kind, listed.load, available.length, ticked.size);
  /* From lg the follow-up kind is the planner: the list beside the session
     being built. Anything else stays one column (D-283-16). */
  const planning = kind === "follow_up" && listed.load === "ready" && !listEmpty;

  async function save(): Promise<void> {
    if (title.trim() === "") {
      setFailure("Give the session a name.");
      return;
    }

    notePress();
    setFailure(null);
    setSaving(true);
    try {
      const session = await apiFetch<OutingSession>("/sessions", {
        method: "POST",
        body: JSON.stringify(
          kind === "follow_up"
            ? { title: title.trim(), kind, householdIds: [...ticked] }
            : { title: title.trim(), kind },
        ),
      });
      setTitle("");
      setKind("regular");
      setUnticked(new Set());
      setRereading(null);
      setOpen(false);
      giveBack(opener);
      onCreated(session);
    } catch (error) {
      setFailure(failureLine(error, "Could not create the session."));
      /* A household left the list since it was read: read it again, keeping
         what was unticked, and the sort and filters (D-283-18). Focus is
         given back when that lands. */
      if (error instanceof ApiRequestError && error.code === "not_on_follow_up_list") {
        rereadAfterRefusal();
      } else {
        giveBack();
      }
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <button
        ref={opener}
        type="button"
        onClick={() => {
          setOpen(true);
          setRereading(null);
          void loadList();
        }}
        className="min-h-12 w-full btn-secondary scroll-clear-nav rounded-xl text-body font-medium lg:w-auto lg:px-6"
      >
        New session
      </button>
    );
  }

  return (
    <div className="@container/plan">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
        noValidate
        className={`rounded-xl border border-border bg-surface p-4 ${
          planning
            ? "planner:grid planner:grid-cols-[minmax(0,1fr)_var(--container-plan-pane)] planner:grid-rows-[auto_1fr] planner:gap-x-4 planner:p-3"
            : "lg:max-w-sheet"
        }`}
      >
        <div className={planning ? "planner:col-start-2 planner:row-start-1" : ""}>
          <fieldset>
            <legend className="mb-1 text-body font-medium">What kind of session?</legend>
            {/* Cards stack, so a long hint reflows at large text rather than
            squeezing its neighbour (D-111-25). */}
            <div className="space-y-2">
              {SESSION_KINDS.map((option) => {
                const on = option.value === kind;
                return (
                  /* The words drop under the radio once they would have under
                 12ch beside it: at the largest text "Door-to-door" was set
                 a word a line (D-111-35). */
                  <label
                    key={option.value}
                    className={`flex min-h-11 cursor-pointer flex-wrap gap-x-3 gap-y-1 rounded-lg border p-3 ${
                      on ? "border-primary bg-primary/10" : "border-border-strong"
                    }`}
                  >
                    <input
                      type="radio"
                      name="session-kind"
                      value={option.value}
                      checked={on}
                      onChange={() => {
                        setKind(option.value);
                      }}
                      className="mt-1 size-5 shrink-0 accent-primary"
                    />
                    <span className="min-w-0 flex-[1_1_12ch]">
                      <span className="block text-body font-semibold">{option.label}</span>
                      <span className="block text-caption text-foreground-muted">
                        {option.value === "follow_up" && listEmpty ? EMPTY_LIST : option.hint}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
            {/* Outside the card, so a tap on it opens the list rather than
            choosing the kind. */}
            {listEmpty ? (
              <Link
                href="/admin/follow-ups?tab=list"
                className="mt-1 inline-flex min-h-11 items-center text-body font-medium btn-text"
              >
                Open the follow-up list
              </Link>
            ) : null}
            <p className="mt-1 text-caption text-foreground-muted">
              You can&apos;t change this later.
            </p>
          </fieldset>

          <label htmlFor="session-title" className="mt-4 mb-1 block text-body font-medium">
            Name this session
          </label>
          <input
            id="session-title"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
            }}
            placeholder={PLACEHOLDER[kind]}
            className="min-h-12 field"
          />
        </div>

        {planning ? (
          <fieldset
            ref={pickerRef}
            tabIndex={-1}
            className="mt-4 min-w-0 focus:outline-none planner:col-start-1 planner:row-span-2 planner:row-start-1 planner:mt-0"
          >
            <legend className="mb-1 text-body font-medium">Households to visit</legend>
            <p className="mb-2 text-caption text-foreground-muted">
              Everything on the follow-up list is ticked. Untick any you won&apos;t visit in this
              session.
            </p>
            <HouseholdPicker
              rows={rows}
              ticked={ticked}
              onChange={(next) => {
                setUnticked(new Set(available.filter((id) => !next.has(id))));
              }}
              onHistory={setViewing}
            />
          </fieldset>
        ) : null}

        {/* Create draft, why it waits and why it failed, as one block brought
          clear of the nav and a banner floating on it (D-195-1). Said atop
          the form, a failure pushed Create draft under the install banner,
          and at the largest text was above the screen (#232). Under the
          button, as on the Sessions list below (D-213-1), so a second try
          leaves Create draft where it was. */}
        <div
          ref={actions}
          className={`mt-3 scroll-clear-nav ${
            planning
              ? "planner:sticky planner:sticky-below-sync planner:col-start-2 planner:row-start-2 planner:mt-0 planner:self-start"
              : ""
          }`}
        >
          {planning ? <PickedCount rows={rows} ticked={ticked} /> : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={saving || blocker !== null}
              aria-describedby={blocker === null ? undefined : "create-blocker"}
              className="min-h-12 flex-[1_1_12ch] btn-primary rounded-xl text-body font-semibold"
            >
              <BusyLabel busy={saving} label="Create draft" busyLabel="Creating…" />
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setFailure(null);
                setRereading(null);
              }}
              className="min-h-12 btn-secondary rounded-xl px-4 text-body font-medium"
            >
              Cancel
            </button>
          </div>
          {/* Why Create draft waits, beside it; a failed read is retried here. */}
          {blocker === null ? null : (
            <div className="mt-2 flex flex-wrap items-center gap-x-3">
              <p id="create-blocker" className="text-caption text-foreground-muted">
                {blocker}
              </p>
              {listed.load === "error" || rereading === "failed" ? (
                <button
                  type="button"
                  onClick={() => {
                    if (rereading === "failed") rereadAfterRefusal();
                    else void loadList();
                  }}
                  className="min-h-11 text-body font-medium btn-text"
                >
                  Try again
                </button>
              ) : null}
            </div>
          )}
          {failure === null ? null : (
            <p role="alert" className="mt-2 notice-danger">
              {failure}
            </p>
          )}
          {/* Under Create draft, not above it: with a real list's blocks it
            pushed the button out of the first screen. */}
          {planning ? <PickedList rows={rows} ticked={ticked} /> : null}
        </div>

        <SheetPresence>
          {viewing === null ? null : (
            <HouseholdHistorySheet
              householdId={viewing.householdId}
              door={`Blk ${viewing.blockName} · ${viewing.unitNumber}`}
              returnFocus={returnTo}
              onClose={() => {
                setViewing(null);
              }}
              onChanged={() => void loadList("quiet")}
            />
          )}
        </SheetPresence>
      </form>
    </div>
  );
}
