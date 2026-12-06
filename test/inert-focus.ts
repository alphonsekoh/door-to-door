import { vi, type MockInstance } from "vitest";

type Focus = (this: HTMLElement, options?: FocusOptions) => void;

/*
 * jsdom lets an element inside an [inert] subtree take focus; a browser
 * does nothing. Without this, a test that ends on a refocus passes when the
 * give-back lands while the page is still inert under a modal, where only
 * useModal's return works in a browser (#318). The caller restores the spy.
 */
export function ignoreFocusWhileInert(): MockInstance<Focus> {
  const real = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "focus")?.value as Focus;
  return vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (
    this: HTMLElement,
    options,
  ) {
    if (this.closest("[inert]") !== null) return;
    real.call(this, options);
  });
}
