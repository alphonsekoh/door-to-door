import type { FollowUp, FollowUpList } from "@/generated/types.gen";
import { apiFetch } from "@/lib/api-client";

/*
 * Every follow-up a query matches, a page at a time, as D-74-61 reads users.
 * Offset paging over a list that changes between pages can hand a note back
 * twice, when one is added ahead of it, so each is kept once, where it first
 * came. One can still be missed when a note ahead of it leaves; the next read
 * has it. Stops on the server's say-so or an empty page, so a miscounting
 * server cannot loop it. A failed page fails the whole read.
 */
export async function loadAllFollowUps(
  query: Readonly<Record<string, string>>,
  pageSize: number,
): Promise<FollowUp[]> {
  return (await readFollowUps(query, { upTo: Infinity, pageSize })).notes;
}

/*
 * The first `upTo` notes of a query, from offset 0, in pages of `pageSize`.
 * A list that was drawn page by page is read again as one window, so it keeps
 * its length. `total` is the server's count on the last page read.
 */
export async function readFollowUps(
  query: Readonly<Record<string, string>>,
  {
    upTo,
    pageSize = 100,
    stale,
  }: {
    upTo: number;
    pageSize?: number;
    /* True once a newer read has overtaken this one: the pages still to come are not fetched. */
    stale?: () => boolean;
  },
): Promise<{ notes: FollowUp[]; total: number }> {
  const notes = new Map<string, FollowUp>();
  let offset = 0;
  for (;;) {
    const params = new URLSearchParams({
      ...query,
      limit: String(Math.min(pageSize, upTo - offset)),
      offset: String(offset),
    });
    const page = await apiFetch<FollowUpList>(`/follow-ups?${params.toString()}`);
    for (const note of page.data) notes.set(note.id, note);
    offset += page.data.length;
    if (
      offset >= upTo ||
      !page.pagination.hasMore ||
      page.data.length === 0 ||
      stale?.() === true
    ) {
      return { notes: [...notes.values()], total: page.pagination.total };
    }
  }
}
