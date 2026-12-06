import { vi, type MockInstance } from "vitest";

type Focus = (this: HTMLElement, options?: FocusOptions) => void;

let spy: MockInstance<Focus> | undefined;

/*
 * jsdom lets an element inside an [inert] subtree take focus; a browser
 * does nothing. Without this, a test that ends on a refocus passes when the
 * give-back lands while the page is still inert under a modal, where only
 * useModal's return works in a browser (#318). The component setup installs
 * it for every test and restores it after.
 */
export function ignoreFocusWhileInert(): MockInstance<Focus> {
  const real = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "focus")?.value as Focus;
  spy = vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (
    this: HTMLElement,
    options,
  ) {
    if (this.closest("[inert]") !== null) return;
    real.call(this, options);
  });
  return spy;
}

/* The options of each focus() call on `element` since the spy was installed
   or last cleared, for tests that assert how focus was given back. */
export function focusCallsOn(element: HTMLElement): (FocusOptions | undefined)[] {
  const calls = spy?.mock.calls ?? [];
  return calls.filter((_, at) => spy?.mock.contexts[at] === element).map(([options]) => options);
}

export function clearFocusCalls(): void {
  spy?.mockClear();
}
