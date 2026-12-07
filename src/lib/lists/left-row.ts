/*
 * A row that left its list after a change made from it is replaced, where it
 * was, by a sentence saying what happened (D-300-2). The place is found again
 * among the rows now drawn from the row's neighbours when it left (D-328-1),
 * or, when none is left, from `at`, its index then (D-300-4).
 */
export type LeftPlace = {
  list: string;
  id: string;
  at: number;
  /* The ids its list drew when it left, in order, its own among them; empty when unread. */
  drawn: readonly string[];
};

export type LeftRow = LeftPlace & {
  /* The row it was drawn inside, as a note is inside its door: placed among those if that leaves too. */
  group: LeftPlace | null;
  words: string;
  n: number;
  /* Said as a plain fact, not a success: a refusal that took the row away. */
  tone?: "info" | undefined;
};

/* Marks what a sentence replaces, named as `leave` names it, never guessed from the markup. */
export function leftRowAttr(
  list: string,
  id: string,
): { "data-left-row": string; "data-left-list": string } {
  return { "data-left-row": `${list}:${id}`, "data-left-list": list };
}

/* The id of a marked row of exactly `list`: never of `list:<door>`, which nests in it. */
function idIn(element: HTMLElement, list: string): string | null {
  const key = element.dataset["leftRow"];
  return element.dataset["leftList"] === list && key !== undefined
    ? key.slice(list.length + 1)
    : null;
}

/* The ids of the rows `list` draws now, in document order. */
export function drawnRows(list: string): string[] {
  const ids: string[] = [];
  for (const element of document.querySelectorAll<HTMLElement>("[data-left-list]")) {
    const id = idIn(element, list);
    if (id !== null) ids.push(id);
  }
  return ids;
}

/* The marked row `element` is drawn inside, if any, with what its list drew. */
export function groupOf(element: HTMLElement): LeftPlace | null {
  const parent = element.parentElement?.closest<HTMLElement>("[data-left-list]");
  const list = parent?.dataset["leftList"];
  const id =
    parent === null || parent === undefined || list === undefined ? null : idIn(parent, list);
  if (list === undefined || id === null) return null;
  const drawn = drawnRows(list);
  return { list, id, at: drawn.indexOf(id), drawn };
}

export function leftRowElement(list: string, id: string): HTMLElement | null {
  const key = leftRowAttr(list, id)["data-left-row"];
  for (const element of document.querySelectorAll<HTMLElement>("[data-left-row]")) {
    if (element.dataset["leftRow"] === key) return element;
  }
  return null;
}

/*
 * Before the nearest row that followed it and is still drawn, else after the
 * nearest that preceded it. When the two differ, rows were reordered or came
 * in between: the place that keeps more of its old neighbours on their side
 * wins, a tie going before the follower (D-328-2). With no neighbour left,
 * its old index, which is the end of a shorter list (D-300-4).
 */
function among(place: LeftPlace, ids: readonly string[]): number {
  const fallback = Math.min(place.at, ids.length);
  const self = place.drawn.indexOf(place.id);
  if (self < 0) return fallback;
  const preceded = place.drawn.slice(0, self).flatMap((id) => {
    const index = ids.indexOf(id);
    return index < 0 ? [] : [index];
  });
  const followed = place.drawn.slice(self + 1).flatMap((id) => {
    const index = ids.indexOf(id);
    return index < 0 ? [] : [index];
  });
  const next = followed[0];
  const previous = preceded[preceded.length - 1];
  if (next === undefined) return previous === undefined ? fallback : previous + 1;
  if (previous === undefined || previous + 1 === next) return next;
  const kept = (gap: number) =>
    preceded.filter((index) => index < gap).length +
    followed.filter((index) => index >= gap).length;
  return kept(previous + 1) > kept(next) ? previous + 1 : next;
}

/*
 * Where the sentence goes among `ids`, the rows of `list` now drawn: before
 * the index returned, or after the last. Null when there is nothing to place:
 * no sentence, another list's, or the row is still drawn. When the row's
 * group is the list and has gone, it goes among the groups where the group was.
 */
export function leftPlace(
  left: LeftRow | null,
  list: string,
  ids: readonly string[],
): number | null {
  if (left === null) return null;
  if (left.list === list) return ids.includes(left.id) ? null : among(left, ids);
  if (left.group?.list === list && !ids.includes(left.group.id)) return among(left.group, ids);
  return null;
}
