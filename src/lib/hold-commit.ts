/*
 * One frame per scroller per commit for HoldStill's line holds (#338): the scroll before
 * the commit, and where the holds so far have asked the page to be. A hold that took its
 * own scroll as the start would read an earlier hold's scrollBy, or a browser clamp, as
 * the member's.
 */
type Commit = { base: number; target: number; members: number; ended: boolean };

const commits = new WeakMap<HTMLElement, Commit>();

export type CommitHold = {
  /* The scroll before the commit, as the first hold on this scroller read it. */
  base: number;
  add: (change: number) => number;
  /* A kept control measured its own place: the target is wherever that left the page. */
  put: (target: number) => number;
  /* Safe to call twice. The last member to leave ends the commit. */
  leave: () => void;
};

export function joinCommit(element: HTMLElement, scroll: number): CommitHold {
  const open = commits.get(element);
  const commit =
    open?.ended === false ? open : { base: scroll, target: scroll, members: 0, ended: false };
  commits.set(element, commit);
  commit.members += 1;
  let left = false;
  return {
    base: commit.base,
    add: (change) => {
      commit.target += change;
      return commit.target;
    },
    put: (target) => {
      commit.target = target;
      return target;
    },
    leave: () => {
      if (left) return;
      left = true;
      commit.members -= 1;
      if (commit.members === 0) {
        // Kept until this synchronous commit is over, for `rejoinCommit`.
        commit.ended = true;
        queueMicrotask(() => {
          if (commits.get(element) === commit) commits.delete(element);
        });
      }
    },
  };
}

/*
 * Joins the commit any hold ran in on this scroller, whether or not holds are still out, or
 * null when none did (#349). For a row's sentence, drawn between the line holds above it and
 * those below: the target is shared, so a hold that runs later keeps its change. A commit is
 * over once the microtask queue runs, so a later one never finds it.
 */
export function rejoinCommit(element: HTMLElement): CommitHold | null {
  const commit = commits.get(element);
  if (commit === undefined) return null;
  commit.ended = false;
  return joinCommit(element, commit.base);
}
