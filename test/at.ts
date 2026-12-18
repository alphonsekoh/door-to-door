/*
 * One of a list a test knows is long enough, without a non-null assertion
 * past `noUncheckedIndexedAccess`: a list that is not fails the test here,
 * saying so.
 */
export function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`expected an item at ${String(index)}`);
  return item;
}

/* The method of a recorded `apiFetch` call, whose mock types its arguments loosely. */
export function methodOf(call: readonly unknown[]): string | undefined {
  return (call[1] as { method?: string } | undefined)?.method;
}
