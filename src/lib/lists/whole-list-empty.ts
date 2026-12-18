/* A filtered read says nothing about the whole list; an unfiltered empty one makes any filter empty (#371). */
export function wholeListEmpty(readFiltered: boolean, filteredNow: boolean): boolean {
  return !readFiltered && !filteredNow;
}
