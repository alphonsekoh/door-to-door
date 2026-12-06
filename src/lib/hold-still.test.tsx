// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ceilingOf,
  clearanceOf,
  holdShift,
  keepShift,
  measureSlot,
  scrollOf,
  scrolledBy,
  scrollerOf,
} from "@/lib/hold-still";

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
  Object.defineProperty(window, "scrollY", { value: 0, configurable: true, writable: true });
});

/* A box at a viewport position; jsdom lays nothing out. */
function box(element: Element, top: number, bottom: number) {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
    top,
    bottom,
    height: bottom - top,
  } as DOMRect);
}

function part(root: HTMLElement, selector: string): HTMLElement {
  const found = root.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
}

function mount(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  document.body.append(root);
  return root;
}

describe("the scroller", () => {
  it("is the panel's body inside one, the page anywhere else", () => {
    const root = mount('<div data-sheet-body=""><p id="in"></p></div><p id="out"></p>');
    const body = root.querySelector<HTMLElement>("[data-sheet-body]");
    expect(scrollerOf(part(root, "#in"))).toBe(body);
    expect(scrollerOf(part(root, "#out"))).toBeNull();
  });

  it("scrolls as far as the page or the body has", () => {
    Object.defineProperty(window, "scrollY", { value: 40, configurable: true, writable: true });
    expect(scrollOf(null)).toBe(40);
    const body = document.createElement("div");
    body.scrollTop = 25;
    expect(scrollOf(body)).toBe(25);
  });

  it("adds a viewport position up to a content one", () => {
    Object.defineProperty(window, "scrollY", { value: 40, configurable: true, writable: true });
    expect(scrolledBy(null)).toBe(40);
    const body = document.createElement("div");
    body.scrollTop = 25;
    box(body, 60, 600);
    expect(scrolledBy(body)).toBe(-35);
  });
});

describe("measureSlot", () => {
  it("reaches from its top to the next element's top, margins and all", () => {
    const root = mount('<div id="slot"></div><p id="next"></p>');
    box(part(root, "#slot"), 100, 140);
    box(part(root, "#next"), 156, 200);
    expect(measureSlot(part(root, "#slot"))).toEqual({
      top: 100,
      extent: 56,
    });
  });

  it("reaches its own height when nothing follows", () => {
    const root = mount('<div id="slot"></div>');
    box(part(root, "#slot"), 100, 140);
    expect(measureSlot(part(root, "#slot"))).toEqual({
      top: 100,
      extent: 40,
    });
  });

  it("starts where the drawn element before it ends when it is hidden with nothing after it", () => {
    const root = mount(
      '<p id="before"></p><div id="skip" hidden></div><div id="slot" hidden></div>',
    );
    box(part(root, "#before"), 20, 90);
    expect(measureSlot(part(root, "#slot"))).toEqual({ top: 90, extent: 0 });
  });

  it("starts at its parent's content when hidden, alone and last", () => {
    const root = mount('<div id="slot" hidden></div>');
    box(root, 30, 300);
    vi.spyOn(window, "getComputedStyle").mockReturnValue({
      borderTopWidth: "2px",
      paddingTop: "8px",
    } as CSSStyleDeclaration);
    expect(measureSlot(part(root, "#slot"))).toEqual({ top: 40, extent: 0 });
  });

  it("starts at its parent's top where the style says nothing", () => {
    const root = mount('<div id="slot" hidden></div>');
    box(root, 30, 300);
    vi.spyOn(window, "getComputedStyle").mockReturnValue({} as CSSStyleDeclaration);
    expect(measureSlot(part(root, "#slot")).top).toBe(30);
  });

  it("starts at 0 when hidden with no parent", () => {
    const slot = document.createElement("div");
    slot.hidden = true;
    expect(measureSlot(slot)).toEqual({ top: 0, extent: 0 });
  });

  it("is nothing where it is hidden, and starts where what follows it does", () => {
    const root = mount('<div id="slot" hidden></div><p id="next"></p>');
    box(part(root, "#slot"), 0, 0);
    box(part(root, "#next"), 120, 200);
    expect(measureSlot(part(root, "#slot"))).toEqual({
      top: 120,
      extent: 0,
    });
  });

  it("in a host reaches to what follows the host, the row's gap and all", () => {
    const root = mount(
      '<div data-slot-host><div id="slot"></div></div><button id="next"></button>',
    );
    box(part(root, "#slot"), 100, 140);
    box(part(root, "#next"), 152, 196);
    expect(measureSlot(part(root, "#slot"))).toEqual({ top: 100, extent: 52 });
  });

  it("in a host, hidden, starts where what follows the host does", () => {
    const root = mount(
      '<div data-slot-host><div id="slot" hidden></div></div><button id="next"></button>',
    );
    box(part(root, "#next"), 120, 164);
    expect(measureSlot(part(root, "#slot"))).toEqual({ top: 120, extent: 0 });
  });

  it("measures against the next element that is drawn, past another hidden slot", () => {
    const root = mount('<div id="slot"></div><div id="gap" hidden></div><p id="next"></p>');
    box(part(root, "#slot"), 100, 140);
    box(part(root, "#gap"), 0, 0);
    box(part(root, "#next"), 150, 200);
    expect(measureSlot(part(root, "#slot")).extent).toBe(50);
  });
});

describe("clearanceOf", () => {
  it("is what the page's slot must clear at the top: its scroll margin", () => {
    const slot = document.createElement("div");
    vi.spyOn(window, "getComputedStyle").mockReturnValue({
      scrollMarginTop: "56px",
    } as CSSStyleDeclaration);
    expect(clearanceOf(slot, null)).toBe(56);
  });

  it("is 0 where the browser says nothing, and in a sheet's body", () => {
    const slot = document.createElement("div");
    expect(clearanceOf(slot, null)).toBe(0);
    vi.spyOn(window, "getComputedStyle").mockReturnValue({
      scrollMarginTop: "56px",
    } as CSSStyleDeclaration);
    expect(clearanceOf(slot, document.createElement("div"))).toBe(0);
  });
});

describe("holdShift", () => {
  const above = { slotTop: 100, scroll: 400, clearance: 56 };

  it("is the line's own change when it began above what can be seen", () => {
    expect(holdShift({ ...above, before: 0, after: 60 })).toBe(60);
    expect(holdShift({ ...above, before: 60, after: 0 })).toBe(-60);
    expect(holdShift({ ...above, before: 40, after: 100 })).toBe(60);
  });

  it("is nothing for a line in view", () => {
    expect(holdShift({ slotTop: 500, scroll: 400, clearance: 56, before: 0, after: 60 })).toBe(0);
  });

  it("holds a line that begins just under the clearance as in view, and just over as above it", () => {
    expect(holdShift({ slotTop: 456, scroll: 400, clearance: 56, before: 0, after: 60 })).toBe(0);
    expect(holdShift({ slotTop: 455, scroll: 400, clearance: 56, before: 0, after: 60 })).toBe(60);
  });

  it("holds a line in view behind a locked page, and not one below its foot", () => {
    const locked = { slotTop: 500, scroll: 400, clearance: 56, locked: true, reach: 700 };
    expect(holdShift({ ...locked, before: 0, after: 60 })).toBe(60);
    expect(holdShift({ ...locked, slotTop: 1100, before: 0, after: 60 })).toBe(0);
  });

  it("ignores a change of half a pixel or less", () => {
    expect(holdShift({ ...above, before: 10, after: 10.5 })).toBe(0);
    expect(holdShift({ ...above, before: 10, after: 10.6 })).toBeCloseTo(0.6);
  });
});

describe("ceilingOf", () => {
  it("is the page's foot less what the nav covers: the slot's bottom scroll margin", () => {
    vi.spyOn(window, "getComputedStyle").mockReturnValue({
      scrollMarginBottom: "100px",
    } as CSSStyleDeclaration);
    expect(ceilingOf(document.createElement("div"), null)).toBe(window.innerHeight - 100);
  });

  it("is the page's foot where the browser says nothing, and a sheet body's own foot", () => {
    expect(ceilingOf(document.createElement("div"), null)).toBe(window.innerHeight);
    const body = document.createElement("div");
    box(body, 60, 600);
    expect(ceilingOf(body, body)).toBe(600);
  });
});

describe("keepShift", () => {
  const held = { floor: 56, ceiling: 668 };

  it("is how far the control moved down, to put it back", () => {
    expect(
      keepShift({ ...held, controlTop: 300, controlBottom: 344, controlNow: 340, lineTop: 300 }),
    ).toBe(40);
  });

  it("scrolls back up by the smallest amount that brings a line above the floor into view", () => {
    // Held, the line would sit at 50 and the floor is 56: 6 more, so the control ends 6 lower.
    expect(
      keepShift({ ...held, controlTop: 90, controlBottom: 134, controlNow: 130, lineTop: 90 }),
    ).toBe(34);
  });

  it("never leaves the control under the nav: it is nudged only as far as the ceiling allows", () => {
    // The line would need a 36px nudge, but the control (bottom 650) has only 18px above the ceiling.
    expect(
      keepShift({ ...held, controlTop: 606, controlBottom: 650, controlNow: 646, lineTop: 60 }),
    ).toBe(40 - 18);
  });

  it("lets a control already under the ceiling go no lower", () => {
    expect(
      keepShift({ ...held, controlTop: 640, controlBottom: 684, controlNow: 680, lineTop: 90 }),
    ).toBe(40);
  });

  it("is nothing for a move of half a pixel or less", () => {
    expect(
      keepShift({ ...held, controlTop: 300, controlBottom: 344, controlNow: 300.4, lineTop: 300 }),
    ).toBe(0);
  });
});
