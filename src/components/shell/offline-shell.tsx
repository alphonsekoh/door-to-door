"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { BlockViews } from "@/components/blocks/block-views";
import { DockHost } from "@/components/ui/docked-actions";
import { PageHeader } from "@/components/ui/page-header";
import { ReloadWhenOnline } from "@/components/pwa/reload-when-online";
import { useSyncQueue } from "@/components/sync/sync-provider";
import { useThreadCache } from "@/components/sync/thread-cache";
import { goTo } from "@/lib/session/navigate";
import { ShellRevisits } from "@/components/shell/shell-revisits";
import {
  type LocalCopy,
  type ShellBlock,
  type UsableCopy,
  offlineRows,
  replaceRevisits,
  shellBlocks,
  shellList,
  usableCopy,
} from "@/lib/offline/local-copy";
import { loadLocalCopy, updateLocalCopy } from "@/lib/offline/local-copy-store";
import { readRevisits } from "@/lib/offline/read-revisits";
import { shellState } from "@/lib/offline/shell-state";
import { shellTarget } from "@/lib/offline/shell-target";
import { type SignedIn, fetchSignedIn } from "@/lib/sync/signed-in";
import type { OutingAnswer } from "@/lib/sync/outing";
import type { RevisitEntry } from "@/generated/types.gen";
import { heldOffListKey } from "@/lib/follow-ups/revisits";
import { savedOnPhoneText } from "@/lib/sync/sync-ui";
import { ConfirmDialog, SheetPresence } from "@/components/ui/sheet";

/*
 * What a reload in a dead zone opens (#77): the service worker's navigation
 * fallback serves the static /offline page, and this reads the last member's
 * local copy at runtime, so nothing about anyone is in the cached HTML
 * (D-32-4). Nobody records until "Continue as <name>": offline, the phone
 * cannot know who is holding it.
 *
 * Every navigation from here would be another cold reload into this page,
 * dropping the form, so blocks are in-page state, the nav is hidden, and the
 * only way out is Continue once the server answers, asked first if the form
 * has input. Sending needs no reload: the queue wakes on `online` itself.
 */

export const PROBE_INTERVAL_MS = 30_000;

type Phase =
  | { kind: "loading" }
  | { kind: "none" }
  | { kind: "gate"; copy: UsableCopy }
  | { kind: "recording"; copy: UsableCopy };

const NO_TEAM: readonly string[] = [];

/* A block open on the shell, and the unit its form starts with. */
type Open = { block: ShellBlock; unit: string };

/* The address the fallback was shown at is where the member was going. */
function returnTarget(): string {
  const { pathname, search } = window.location;
  return pathname === "/offline" ? "/" : pathname + search;
}

/*
 * That address's block, opened as the member continues, with the unit the
 * address named filled in: they were on their way there.
 * Null when it names no block the shell can open.
 */
function openingFor(copy: UsableCopy): Open | null {
  const target = shellTarget(window.location.pathname, window.location.search);
  if (target === null) return null;
  const block = shellBlocks(copy).find((entry) => entry.block.id === target.blockId);
  return block === undefined ? null : { block, unit: target.unit };
}

/*
 * Whether the server can be reached now. Any answer will do, even "nobody
 * signed in": the real screens can deal with that. Not `navigator.onLine`,
 * which says online in a dead zone with one bar. A record reaching the server
 * proves it as well as a probe does, and often sooner. It keeps asking once
 * answered, and `offline` drops it at once, so Continue never offers a full
 * load into a dead zone, which would reload cold into the gate.
 */
function useReachable(probe: () => Promise<SignedIn>, syncedVersion: number): boolean {
  const [answered, setAnswered] = useState(false);
  /* Sends up to this version were before the signal was last lost. */
  const [lostAtVersion, setLostAtVersion] = useState(0);
  const version = useRef(syncedVersion);
  /* In the layout phase: after a passive effect, an `offline` event landing
     between the commit and the effect would read the version before the send
     that showed Continue, and leave it standing. */
  useLayoutEffect(() => {
    version.current = syncedVersion;
  }, [syncedVersion]);

  useEffect(() => {
    let cancelled = false;
    let asking = false;
    /* Bumped on each loss, so an answer to a question asked before it is
       ignored rather than undoing it. */
    let generation = 0;
    const lose = () => {
      setAnswered(false);
      setLostAtVersion(version.current);
    };
    const ask = () => {
      if (asking) return;
      asking = true;
      const askedIn = generation;
      void probe().then((answer) => {
        if (askedIn !== generation) return;
        asking = false;
        if (cancelled) return;
        if (answer.kind === "member") setAnswered(true);
        else lose();
      });
    };
    const onOffline = () => {
      generation += 1;
      asking = false;
      lose();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") ask();
    };
    ask();
    const timer = window.setInterval(ask, PROBE_INTERVAL_MS);
    window.addEventListener("online", ask);
    window.addEventListener("offline", onOffline);
    window.addEventListener("focus", ask);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("online", ask);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("focus", ask);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [probe]);

  return answered || syncedVersion > lostAtVersion;
}

export function OfflineShell({
  load = loadLocalCopy,
  probe = fetchSignedIn,
  navigate = goTo,
  now = Date.now,
  readList = readRevisits,
}: {
  load?: () => Promise<LocalCopy | null>;
  probe?: () => Promise<SignedIn>;
  navigate?: (path: string) => void;
  now?: () => number;
  readList?: (outingId: string) => Promise<RevisitEntry[] | null>;
}) {
  const sync = useSyncQueue();
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  /* Held whole, not by id: a list read again must not close the form a
     member is typing in when it drops their block. */
  const [open, setOpen] = useState<Open | null>(null);
  /*
   * A follow-up session's list, from the copy as the member continues, then
   * as read again once the server can answer, as the block screen does: when
   * signal comes back, a record gets through, the server holds one as off
   * the list (a record held so predates #272, D-272-6), or the member comes
   * back to the app. It keeps Households to revisit current. A failed read
   * keeps the list shown.
   */
  const [revisits, setRevisits] = useState<RevisitEntry[] | null>(null);
  const [dirty, setDirty] = useState(false);
  /* What to do once the member agrees to drop what they typed. */
  const [confirming, setConfirming] = useState<{ run: () => void } | null>(null);
  const reachable = useReachable(probe, sync.syncedVersion);

  /* Before paint, so the nav never shows and the Save bar sits on the
     bottom edge from the first frame. */
  useLayoutEffect(() => {
    shellState.enter();
    const root = document.documentElement.style;
    root.setProperty("--nav-height", "0px");
    root.setProperty("--nav-inset", "0px");
    return () => {
      shellState.leave();
      root.removeProperty("--nav-height");
      root.removeProperty("--nav-inset");
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void load()
      .catch(() => null)
      .then((copy) => {
        if (cancelled) return;
        const usable = usableCopy(copy, now());
        setPhase(usable === null ? { kind: "none" } : { kind: "gate", copy: usable });
      });
    return () => {
      cancelled = true;
    };
  }, [load, now]);

  const unlessDirty = (run: () => void) => {
    if (dirty) setConfirming({ run });
    else run();
  };

  const picked = phase.kind === "recording" ? open?.block : undefined;

  /* Opening a block is in-page state, so nothing else scrolls back up as a
     route change does online: a block opened from far down the home would
     land on its Save button with nothing naming it. Nothing here sets
     smooth scrolling, so this is instant, as a route change is. */
  const pickedId = picked?.block.id ?? null;
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [pickedId]);
  /* Nor is the new screen announced, as a route change's title is online:
     the title stays "Offline". Focus on the heading reads it out, on the way
     in and on the way back, but not as the shell first opens. A passive
     effect, not a layout one: leaving through "Leave" closes
     the dialog in this same commit, and the dialog holds the page inert
     until its own passive clean-up, which runs before this effect does. */
  const heading = useRef<HTMLHeadingElement>(null);
  const shownId = useRef<string | null>(null);
  useEffect(() => {
    if (shownId.current !== pickedId) heading.current?.focus({ preventScroll: true });
    shownId.current = pickedId;
  }, [pickedId]);

  return (
    <DockHost className="space-y-compact">
      {/*
        Once a block is open it is the title, inline with the way back to the
        blocks, as the online recording screen is: with the page's own title
        and a row for the block above it, the unit number opened under Save
        at large text.
      */}
      {picked === undefined ? (
        <PageHeader title="Offline" titleRef={heading} />
      ) : (
        <PageHeader
          title={`Blk ${picked.block.name}`}
          subtitle={picked.block.street}
          back={{
            label: revisits === null ? "All blocks" : "The list",
            onBack: () => {
              unlessDirty(() => {
                setOpen(null);
              });
            },
          }}
          titleRef={heading}
          inline
        />
      )}

      {/*
        Held one line high, as high as Continue, so nothing moves when it
        turns up. It is what tells a member in a dead stairwell their records
        are safe, so it is never cut short: at large text it wraps, and
        Continue drops under it, and then the row may change height. Its edge
        is a ring, not a border, so the two are one height. Compact on a
        short screen, so the form is still in view under it.
      */}
      <div
        aria-live="polite"
        className="flex control-compact flex-wrap items-center gap-x-3 rounded-lg bg-surface-muted px-3 ring-1 ring-border ring-inset"
      >
        <span className="min-w-0 flex-[1_1_12ch]">
          {reachable ? "Back online." : "Offline. Records save on this phone."}
        </span>
        {reachable ? (
          <button
            type="button"
            onClick={() => {
              unlessDirty(() => {
                navigate(returnTarget());
              });
            }}
            className="ml-auto control-compact shrink-0 font-medium btn-text"
          >
            Continue
          </button>
        ) : null}
      </div>

      {/* Mounted from the first render, not once the copy is read: signal
          coming back while it loads would otherwise go unheard. */}
      {phase.kind === "recording" ? null : <ReloadWhenOnline />}

      {phase.kind === "loading" ? (
        <p className="text-body text-foreground-muted">Looking for what is saved on this phone…</p>
      ) : null}

      {phase.kind === "none" ? (
        <>
          <p className="text-body">
            Nothing is saved on this phone to record with. Connect and open your session first.
          </p>
          <form action="/" method="get">
            <button
              type="submit"
              className="min-h-12 btn-primary rounded-xl px-6 text-body font-semibold"
            >
              Try again
            </button>
          </form>
        </>
      ) : null}

      {phase.kind === "gate" ? (
        <>
          <button
            type="button"
            onClick={() => {
              shellState.continueAs(phase.copy.member.id);
              setOpen(openingFor(phase.copy));
              setRevisits(phase.copy.revisits);
              setPhase({ kind: "recording", copy: phase.copy });
            }}
            className="min-h-14 w-full btn-primary rounded-xl px-4 text-title font-semibold"
          >
            Continue as {phase.copy.member.name}
          </button>
          <p className="text-body text-foreground-muted">
            Not {phase.copy.member.name}? Sign in when you have signal.
          </p>
        </>
      ) : null}

      {phase.kind === "recording" ? (
        <Recording
          copy={phase.copy}
          open={open}
          revisits={revisits}
          onRevisits={setRevisits}
          records={sync.records}
          syncedVersion={sync.syncedVersion}
          reachable={reachable}
          readList={readList}
          queueOpen={sync.enqueue !== null}
          onOpen={setOpen}
          onDirtyChange={setDirty}
        />
      ) : null}

      <SheetPresence>
        {confirming === null ? null : (
          <ConfirmDialog
            title="Leave without saving this visit?"
            detail="What you typed for this unit has not been saved."
            confirmLabel="Leave"
            busy={false}
            onConfirm={() => {
              setConfirming(null);
              confirming.run();
            }}
            onCancel={() => {
              setConfirming(null);
            }}
          />
        )}
      </SheetPresence>
    </DockHost>
  );
}

function Recording({
  copy,
  open,
  revisits,
  onRevisits,
  records,
  syncedVersion,
  reachable,
  readList,
  queueOpen,
  onOpen,
  onDirtyChange,
}: {
  copy: UsableCopy;
  open: Open | null;
  revisits: RevisitEntry[] | null;
  onRevisits: (list: RevisitEntry[]) => void;
  records: ReturnType<typeof useSyncQueue>["records"];
  syncedVersion: number;
  reachable: boolean;
  readList: (outingId: string) => Promise<RevisitEntry[] | null>;
  queueOpen: boolean;
  onOpen: (open: Open) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const outingId = copy.outing.id;
  const followUp = copy.outing.kind === "follow_up";
  /* The copy's outing is the only one this page can know about. */
  const loadSession = useCallback(
    (): Promise<OutingAnswer> => Promise.resolve({ kind: "running", id: outingId }),
    [outingId],
  );

  /* Only the newest answer lands. */
  const generation = useRef(0);
  const recheck = useCallback(async (): Promise<RevisitEntry[] | null> => {
    const mine = ++generation.current;
    const list = await readList(outingId);
    if (list !== null && mine === generation.current) {
      onRevisits(list);
      updateLocalCopy((current) => replaceRevisits(current, outingId, list, Date.now())).catch(
        () => undefined,
      );
    }
    return list;
  }, [readList, outingId, onRevisits]);

  /* The threads the copy holds, read again once the server answers. */
  const { threads, noteRead } = useThreadCache({
    outingId,
    revisits,
    preload: reachable && followUp,
    copy,
  });

  /* A record held or sent proves the server answered, sooner than the
     reconnect row may say so. */
  const heldOffList = heldOffListKey(records);
  useEffect(() => {
    if (!followUp) return;
    const timer = setTimeout(() => void recheck(), 0);
    return () => {
      clearTimeout(timer);
    };
  }, [followUp, reachable, recheck, syncedVersion, heldOffList]);

  useEffect(() => {
    if (!followUp) return;
    const again = () => {
      if (document.visibilityState === "visible") void recheck();
    };
    window.addEventListener("focus", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.removeEventListener("focus", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, [followUp, recheck]);

  /* A block open is the form alone, under its own title (above); the sync
     bar counts what is waiting meanwhile. */
  if (open !== null) {
    const { block, unit } = open;
    return (
      <BlockViews
        blockId={block.block.id}
        known={block.households}
        rows={offlineRows(block, records, outingId)}
        sessionId={outingId}
        loadSession={loadSession}
        onRecorded={() => undefined}
        teamIds={NO_TEAM}
        offline
        onDirtyChange={onDirtyChange}
        followUp={followUp ? { revisits, recheck } : null}
        initialUnit={unit}
        {...(followUp ? { threads, onThreadRead: noteRead } : {})}
        unitsNote={
          block.savedAt !== null
            ? null
            : block.households.length === 0
              ? "Its earlier units are not on this phone. Open it with signal to save them."
              : "This block was not opened with signal, so only its households on the list are saved on this phone."
        }
        {...(block.savedAt === null ? { emptyText: "None recorded on this phone yet." } : {})}
      />
    );
  }

  const openBlock = (block: ShellBlock, unit: string) => {
    onOpen({ block, unit });
  };

  return (
    <>
      <div>
        <p className="text-body font-medium">{copy.outing.title}</p>
        {/* Its line is held while the queue opens, so the list below stays put. */}
        <p className="min-h-6 text-body text-foreground-muted">
          {queueOpen ? savedOnPhoneText(records) : null}
        </p>
      </div>

      {revisits === null ? (
        <SavedBlocks
          blocks={shellBlocks({ ...copy, revisits })}
          label={followUp ? "Blocks in this session" : "Blocks saved on this phone"}
          onOpen={openBlock}
        />
      ) : (
        <>
          <ShellRevisits
            groups={shellList(copy.blocks, revisits)}
            records={records}
            sessionId={outingId}
            onOpen={openBlock}
          />
          <section aria-labelledby="shell-session-blocks-heading" className="space-y-3">
            <h2 id="shell-session-blocks-heading" className="text-title font-semibold">
              Blocks in this session
            </h2>
            <p className="text-caption text-foreground-muted">
              For recording a unit that is not on the list.
            </p>
            <SavedBlocks
              blocks={shellBlocks({ ...copy, revisits })}
              label={null}
              onOpen={openBlock}
            />
          </section>
        </>
      )}
    </>
  );
}

function SavedBlocks({
  blocks,
  label,
  onOpen,
}: {
  blocks: readonly ShellBlock[];
  label: string | null;
  onOpen: (block: ShellBlock, unit: string) => void;
}) {
  return (
    <ul className="space-y-2" aria-label={label ?? undefined}>
      {blocks.map((entry) => (
        <li key={entry.block.id}>
          <button
            type="button"
            onClick={() => {
              onOpen(entry, "");
            }}
            className="flex min-h-16 w-full press flex-col justify-center rounded-xl border border-border bg-surface px-4 py-3 text-left"
          >
            <span className="block text-title font-semibold">Blk {entry.block.name}</span>
            <span className="block truncate text-caption text-foreground-muted">
              {entry.block.street}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
