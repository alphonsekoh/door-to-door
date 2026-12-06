"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BlockCard } from "@/components/blocks/block-card";
import { RevisitList } from "@/components/follow-ups/revisit-list";
import { KindBadge } from "@/components/sessions/kind-badge";
import { useLocalCopyWriter } from "@/components/sync/local-copy-writer";
import { OutingTeam } from "@/components/teams/outing-team";
import { ListNote } from "@/components/ui/list-note";
import { HintCard } from "@/components/ui/hint-card";
import { PageHeader } from "@/components/ui/page-header";
import { WholeWords } from "@/components/ui/unit-number";
import type { ActiveSession } from "@/generated/types.gen";
import { ApiRequestError, apiFetch } from "@/lib/api-client";
import { failureLine } from "@/lib/failure-line";
import { usePressFocus } from "@/lib/hooks/use-press-focus";
import { answered, failed, type Held, type Read } from "@/lib/lists/held";
import { useRole } from "@/lib/hooks/use-role";
import { knownSessionKind } from "@/lib/session/known-kind";

/* Long enough not to drain a phone, short enough that a block added
 * mid-session appears without anyone being told to refresh. */
const POLL_INTERVAL_MS = 30_000;

/* Null data is a session that is not running: an ordinary state, not a failure. */
type State = Held<ActiveSession | null>;

export function ActiveSessionScreen() {
  const [state, setState] = useState<State>({ status: "loading" });
  const [refreshing, setRefreshing] = useState(false);
  /* Tells the team card to re-read along with every load. */
  const [tick, setTick] = useState(0);

  const { noteOuting } = useLocalCopyWriter();
  /* Only a press on Refresh disables it; a poll reads quietly, so a focused
     Refresh keeps focus (#316). The newest read to land re-enables it and
     gives focus back using the press noted; a Refresh pressed while a poll
     is out becomes the newest and the poll's answer is dropped. A failed
     Refresh keeps the button, its line says so (D-301-6). */
  const { notePress, giveBack } = usePressFocus();
  /* A slow read must not land over a newer one: a failed Refresh would show its
     line under fresh data, or an older poll would clear it. */
  const generation = useRef(0);
  /* An interval poll waits while another read is out: it would be the
     newest, and drop that read's answer or its failure line. */
  const out = useRef(0);

  const load = useCallback(
    async (read: Extract<Read, "first" | "poll" | "reload">) => {
      if (read === "poll" && out.current > 0) return;
      out.current += 1;
      const mine = ++generation.current;
      if (read === "reload") setRefreshing(true);
      try {
        const data = await apiFetch<ActiveSession>("/sessions/active");
        if (mine !== generation.current) return;
        setState((previous) => answered(previous, data, read));
        setTick((current) => current + 1);
        knownSessionKind.note(data.session.kind);
      } catch (error) {
        if (mine !== generation.current) return;
        if (error instanceof ApiRequestError && error.status === 404) {
          setState((previous) => answered(previous, null, read));
          knownSessionKind.note(null);
        } else {
          setState((previous) =>
            failed(previous, read, failureLine(error, "Could not load the session.")),
          );
        }
      } finally {
        out.current -= 1;
        if (mine === generation.current) {
          setRefreshing(false);
          giveBack();
        }
      }
    },
    [giveBack],
  );

  useEffect(() => {
    /*
     * Deferred rather than called inline: load() sets state, and React warns
     * that doing so synchronously inside an effect triggers a cascading render.
     */
    const initial = setTimeout(() => void load("first"), 0);
    /* Nobody sees a hidden tab, so its poll asks nothing (#252). One missed
       while hidden is made up the moment the tab is seen again. */
    let missed = false;
    const timer = setInterval(() => {
      if (document.visibilityState === "hidden") {
        missed = true;
        return;
      }
      void load("poll");
    }, POLL_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState !== "visible" || !missed) return;
      missed = false;
      void load("poll");
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  /* Each answer goes into the offline copy; a failure says nothing about
     the session, so it changes nothing there: keyed on the data, a note
     added to the state leaves it alone (D-301-9). */
  const answer = state.status === "ready" ? state.data : undefined;
  useEffect(() => {
    if (answer !== undefined) noteOuting(answer);
  }, [answer, noteOuting]);

  /* The instruction depends on the kind of session, so it is said only
     once the session is known. */
  const header = (
    <PageHeader
      title="Active session"
      subtitle={
        state.status !== "ready" || state.data === null
          ? undefined
          : state.data.session.kind === "follow_up"
            ? "Tap a household to record your visit."
            : "Pick a block to start recording."
      }
    />
  );

  return (
    <>
      {header}
      {state.status === "loading" ? (
        <p className="text-body text-foreground-muted">Loading…</p>
      ) : (
        <SessionBody
          state={state}
          load={load}
          onRefresh={() => {
            notePress();
            void load("reload");
          }}
          refreshing={refreshing}
          tick={tick}
        />
      )}
    </>
  );
}

function SessionBody({
  state,
  load,
  onRefresh,
  refreshing,
  tick,
}: {
  state: Exclude<State, { status: "loading" }>;
  load: (read: "first") => Promise<void>;
  onRefresh: () => void;
  refreshing: boolean;
  tick: number;
}) {
  const { isAdmin } = useRole();

  if (state.status === "error") {
    return (
      <div role="alert" className="rounded-xl border border-border bg-surface-muted p-4">
        <p className="text-body">{state.message}</p>
        <button
          type="button"
          onClick={() => void load("first")}
          className="mt-3 min-h-11 btn-primary rounded-lg px-4 text-body font-medium"
        >
          Try again
        </button>
      </div>
    );
  }

  if (state.data === null) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-surface-muted p-5">
        <p className="text-body font-medium">No session is running.</p>
        <p className="mt-1 text-body text-foreground-muted">
          An admin starts a session before you can record visits.
        </p>
      </div>
    );
  }

  const { session, blocks } = state.data;
  const { note } = state;
  const followUp = session.kind === "follow_up";

  return (
    <div className="space-y-4">
      {/* Wraps at large text sizes, so the title is not squeezed into a
          one-word column beside Refresh. */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 text-body font-medium break-words">
          {session.title} <KindBadge kind={session.kind} />
        </p>
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="min-h-11 shrink-0 btn-secondary rounded-lg px-3 text-caption font-medium"
        >
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {/* No Try again: Refresh above is the retry. */}
      <ListNote note={note} />

      {followUp ? (
        <>
          {/* Two lines at phone width, and the hint under the list: on a
              first visit both above it pushed the first household below
              the fold. */}
          <p className="notice-info">
            <span className="font-semibold">
              <WholeWords text="Follow-up session." />
            </span>{" "}
            Visit the households below; other units in their blocks can be recorded too.
          </p>
          {/* The list stands in for the block cards: each group opens its block. */}
          <RevisitList
            key={state.data.session.id}
            active={state.data}
            tick={tick}
            isAdmin={isAdmin}
          />
          <HintCard id="follow-up-session" title="How a follow-up session works">
            Tap a household to record your visit. Saving your visit marks the household&apos;s
            follow-up done. If it still needs another visit, tap Undo, or Reopen on this list. Use
            Mark done for one finished without a visit. Knocked on a door that isn&apos;t on the
            list? Record it in its block as usual, then tap Suggest a return visit if it needs one;
            an admin reviews it.
          </HintCard>
          {/* The list shows only blocks with listed households, so a unit
              elsewhere in the session's blocks is recorded from here. */}
          {blocks.length > 0 ? (
            <section aria-labelledby="session-blocks-heading" className="space-y-2">
              <h2 id="session-blocks-heading" className="text-title font-semibold">
                Blocks in this session
              </h2>
              <p className="text-caption text-foreground-muted">
                For recording a unit that is not on the list.
              </p>
              <ul className="space-y-2">
                {blocks.map((entry) => (
                  <BlockCard key={entry.block.id} entry={entry} />
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : blocks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface-muted p-5">
          <p className="text-body font-medium">No blocks yet.</p>
          <p className="mt-1 text-body text-foreground-muted">
            An admin can add blocks while the session is running — refresh to see them.
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {blocks.map((entry) => (
            <BlockCard key={entry.block.id} entry={entry} />
          ))}
        </ul>
      )}

      <OutingTeam sessionId={session.id} tick={tick} />
    </div>
  );
}
