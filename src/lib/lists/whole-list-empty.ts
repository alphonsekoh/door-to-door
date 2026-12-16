/*
 * Whether an empty list may say the whole list is empty (#371). The held rows
 * must have been read with no filter, and none may be chosen now: a filtered
 * read that came back empty says nothing about the whole list, so after Clear
 * filters the matches line stays until an unfiltered read lands. An unfiltered
 * empty read does make any filter chosen next empty, which is why the matches
 * line shows at once there.
 */
export function wholeListEmpty(readFiltered: boolean, filteredNow: boolean): boolean {
  return !readFiltered && !filteredNow;
}
