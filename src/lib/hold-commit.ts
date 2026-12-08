/*
 * One frame per scroller per commit for HoldStill's line holds (#338): the scroll before
 * the commit, and where the holds so far have asked the page to be. A hold that took its
 * own scroll as the start would read an earlier hold's scrollBy, or a browser clamp, as
 * the member's.
 */
type Commit = { base: number; target: number; members: number };

const commits = new WeakMap<HTMLElement, Commit>();

export type CommitHold = {
  /* The scroll before the commit, as the first hold on this scroller read it. */
  base: number;
  /* A line's own change: moves the target and returns it. */
  add: (change: number) => number;
  /* A kept control measured its own place: the target is wherever that left the page. */
  put: (target: number) => number;
  /* Safe to call twice. The last member to leave ends the commit. */
  leave: () => void;
};

export function joinCommit(element: HTMLElement, scroll: number): CommitHold {
  const commit = commits.get(element) ?? { base: scroll, target: scroll, members: 0 };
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
      if (commit.members === 0) commits.delete(element);
    },
  };
}
