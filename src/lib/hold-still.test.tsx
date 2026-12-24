// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  aboveShift,
  ceilingOf,
  clearanceOf,
  roomOf,
  commitShift,
  holdShift,
  inViewShift,
  keepShift,
  measureSlot,
  pinnedFoot,
  scrollEndOf,
  scrollOf,
  scrolledBy,
  scrollerOf,
  tapFloor,
  tapOf,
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

describe("tapOf", () => {
  /* The click as a listener sees it during dispatch, and after. */
  function clicked(target: Element, init: MouseEventInit) {
    const seen: { during: MouseEvent | null; phase: number } = { during: null, phase: -1 };
    const listener = (event: MouseEvent) => {
      seen.during = event;
      seen.phase = event.eventPhase;
    };
    document.addEventListener("click", listener, { capture: true });
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, ...init }));
    document.removeEventListener("click", listener, { capture: true });
    return seen;
  }

  function button() {
    document.body.innerHTML = "<button><span>Done</span></button>";
    const control = document.querySelector("button");
    const label = document.querySelector("span");
    if (control === null || label === null) throw new Error("no button");
    box(control, 200, 298);
    return { control, label };
  }

  it("is the button and how far down it the pointer landed, for a click on a span inside it", () => {
    const { control, label } = button();
    let tap: ReturnType<typeof tapOf> = null;
    const listener = (event: MouseEvent) => {
      tap = tapOf(event);
    };
    document.addEventListener("click", listener, { capture: true });
    label.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1, clientY: 230 }));
    document.removeEventListener("click", listener, { capture: true });
    expect(tap).toEqual({ control, offset: 30 });
  });

  it("is null for no click", () => {
    expect(tapOf(null)).toBeNull();
  });

  it("is null for a click already over", () => {
    const { label } = button();
    const { during } = clicked(label, { detail: 1, clientY: 230 });
    expect(during?.eventPhase).toBe(Event.NONE);
    expect(tapOf(during)).toBeNull();
  });

  it("is null for a key press, which has no pointer", () => {
    const { label } = button();
    let tap: ReturnType<typeof tapOf> = { control: document.createElement("button"), offset: 0 };
    const listener = (event: MouseEvent) => {
      tap = tapOf(event);
    };
    document.addEventListener("click", listener, { capture: true });
    label.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0, clientY: 230 }));
    document.removeEventListener("click", listener, { capture: true });
    expect(tap).toBeNull();
  });

  it("is null for a press in no button", () => {
    document.body.innerHTML = "<p>text</p>";
    let tap: ReturnType<typeof tapOf> = { control: document.createElement("button"), offset: 0 };
    const listener = (event: MouseEvent) => {
      tap = tapOf(event);
    };
    document.addEventListener("click", listener, { capture: true });
    document
      .querySelector("p")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1, clientY: 5 }));
    document.removeEventListener("click", listener, { capture: true });
    expect(tap).toBeNull();
  });

  it("is null when the target is not an element", () => {
    let tap: ReturnType<typeof tapOf> = { control: document.createElement("button"), offset: 0 };
    const listener = (event: MouseEvent) => {
      tap = tapOf(event);
    };
    window.addEventListener("click", listener, { capture: true });
    window.dispatchEvent(new MouseEvent("click", { detail: 1, clientY: 5 }));
    window.removeEventListener("click", listener, { capture: true });
    expect(tap).toBeNull();
  });
});

describe("tapFloor", () => {
  it.each([
    ["a tap well below the band, where the clearance holds", 1068, 0, 1056],
    ["a tap in the band, 12px of sentence above it", 1020, 0, 1008],
    ["a tap just under a pinned bar, which wins over the margin", 1050, 44, 1044],
    ["a bar wrapped taller than the clearance, which caps it", 1075, 70, 1056],
    ["a panel, with no pinned chrome to count", 1005, -Infinity, 993],
    ["a tap in the view's top 12px, never above the view", 1007, 0, 1000],
  ])("is as the rule says for %s", (_what, tap, pinned, floor) => {
    expect(tapFloor({ view: 1000, clearance: 56, tap, pinned })).toBe(floor);
  });
});

describe("pinnedFoot", () => {
  afterEach(() => {
    document.documentElement.style.removeProperty("--banner-top");
  });

  function bar(bottom: number) {
    const element = document.createElement("div");
    element.setAttribute("data-sync-pinned", "");
    document.body.append(element);
    box(element, bottom - 44, bottom);
  }

  it("is 0 with nothing pinned", () => {
    expect(pinnedFoot()).toBe(0);
  });

  it("reaches the update banner's foot", () => {
    document.documentElement.style.setProperty("--banner-top", "40px");
    expect(pinnedFoot()).toBe(40);
  });

  it("reaches the pinned sync row's foot", () => {
    bar(84);
    expect(pinnedFoot()).toBe(84);
  });

  it("reaches the lower of the two", () => {
    document.documentElement.style.setProperty("--banner-top", "40px");
    bar(84);
    expect(pinnedFoot()).toBe(84);
  });

  it("is never above the view's top, whatever a row scrolled out reports", () => {
    bar(-10);
    expect(pinnedFoot()).toBe(0);
  });

  describe("with the sentence in a table", () => {
    function inTable(headBottom: number) {
      const sentence = document.createElement("p");
      const table = document.createElement("table");
      table.innerHTML = "<thead><tr><th>Name</th></tr></thead><tbody><tr><td></td></tr></tbody>";
      part(table, "td").append(sentence);
      document.body.append(table);
      box(part(table, "th"), headBottom - 40, headBottom);
      return sentence;
    }

    it("reaches the table head's foot", () => {
      expect(pinnedFoot(inTable(48))).toBe(48);
    });

    it("reaches the lowest of the banner, the sync row and the head", () => {
      document.documentElement.style.setProperty("--banner-top", "40px");
      bar(84);
      expect(pinnedFoot(inTable(48))).toBe(84);
      expect(pinnedFoot(inTable(120))).toBe(120);
    });

    it("counts a head that is not shown, a card layout's, as 0", () => {
      expect(pinnedFoot(inTable(0))).toBe(0);
    });

    it("ignores a sentence outside any table", () => {
      expect(pinnedFoot(document.createElement("p"))).toBe(0);
    });
  });
});

describe("aboveShift", () => {
  /* A sentence 82 tall at [100, 182], its row's foot at 400: at the foot it would sit at
     [318, 400], its middle at 359. The view's top, with the banner, is 56. */
  const sentence = { top: 100, bottom: 182, rowBottom: 400, floor: 56, ceiling: 700 };

  it("puts the sentence's foot at the row's foot when there is no tap to keep", () => {
    expect(aboveShift({ ...sentence, tap: null })).toBe(-218);
  });

  it("keeps the foot for a tap in the sentence's lower half there", () => {
    expect(aboveShift({ ...sentence, tap: 380 })).toBe(-218);
  });

  it("keeps the foot for a tap exactly at its middle", () => {
    expect(aboveShift({ ...sentence, tap: 359 })).toBe(-218);
  });

  it("puts the sentence's middle on a tap in its upper half", () => {
    expect(aboveShift({ ...sentence, tap: 330 })).toBe(-189);
  });

  it("puts the sentence's middle on a tap above where it would land", () => {
    expect(aboveShift({ ...sentence, tap: 200 })).toBe(-59);
  });

  it("keeps the sentence's top at the floor for a tap too near the view's top", () => {
    expect(aboveShift({ ...sentence, tap: 60 })).toBe(44);
  });

  it("keeps the foot for a tap below the row's foot", () => {
    expect(aboveShift({ ...sentence, tap: 450 })).toBe(-218);
  });

  it("stops the foot at the ceiling when the row's own foot was under the nav (#340)", () => {
    expect(aboveShift({ ...sentence, rowBottom: 760, tap: 740 })).toBe(-518);
  });

  it("keeps the foot at the row's foot with no tap, whatever the ceiling", () => {
    expect(aboveShift({ ...sentence, rowBottom: 760, tap: null })).toBe(-578);
  });

  it("lets the floor win when the sentence cannot clear both", () => {
    expect(
      aboveShift({ top: 100, bottom: 900, rowBottom: 1000, tap: 690, floor: 56, ceiling: 700 }),
    ).toBe(44);
  });

  describe("alone, with no nearest scroll to follow (#353)", () => {
    it("stops the top at the floor where the row's foot would lift it above", () => {
      // The row's foot is 44 below the floor: at the foot the sentence's top would be at 18.
      expect(aboveShift({ ...sentence, rowBottom: 100, tap: 90 })).toBe(82);
      expect(aboveShift({ ...sentence, rowBottom: 100, tap: 90, alone: true })).toBe(44);
    });

    it("keeps the foot where the whole sentence fits under the floor", () => {
      expect(aboveShift({ ...sentence, tap: 380, alone: true })).toBe(-218);
    });
  });
});

describe("inViewShift", () => {
  const row = { top: 1184, bottom: 1250, rowTop: 1184, floor: 1056, ceiling: 1596 };

  it("puts the sentence's top at the row's when there is no tap, though it was drawn 40 higher", () => {
    expect(inViewShift({ ...row, top: 1144, bottom: 1210, tap: null })).toBe(-40);
  });

  it("keeps the top at the row's when it holds the tap with 12px either side", () => {
    expect(inViewShift({ ...row, tap: 1220 })).toBe(0);
  });

  it("judges held at the row's top, not where the sentence was drawn", () => {
    expect(inViewShift({ ...row, top: 1144, bottom: 1210, tap: 1220 })).toBe(-40);
  });

  it("holds a tap exactly 12px inside either edge", () => {
    expect(inViewShift({ ...row, tap: 1196 })).toBe(0);
    expect(inViewShift({ ...row, tap: 1238 })).toBe(0);
  });

  it("puts the middle on a tap 11px from the foot", () => {
    expect(inViewShift({ ...row, tap: 1239 })).toBe(-22);
  });

  it("puts the middle on a tap 11px from the top", () => {
    expect(inViewShift({ ...row, tap: 1195 })).toBe(22);
  });

  it("puts the middle on a tap low in a row much taller than the sentence", () => {
    expect(inViewShift({ ...row, tap: 1330 })).toBe(-113);
  });

  it("absorbs a line that arrived above in the same commit", () => {
    expect(inViewShift({ ...row, top: 1224, bottom: 1290, tap: 1330 })).toBe(-73);
  });

  it("stops the foot at the ceiling for a tap near the nav", () => {
    expect(inViewShift({ ...row, tap: 1580 })).toBe(-346);
  });

  it("puts the middle on a tap above the row", () => {
    expect(inViewShift({ ...row, tap: 1180 })).toBe(37);
  });

  it("stops the top at the floor for a top-edge tap near the view's top", () => {
    expect(
      inViewShift({ top: 1060, bottom: 1126, rowTop: 1060, tap: 1064, floor: 1052, ceiling: 1596 }),
    ).toBe(8);
  });

  it("lets the floor win when the sentence cannot clear both", () => {
    expect(
      inViewShift({ top: 1100, bottom: 1700, rowTop: 1100, tap: 1105, floor: 1056, ceiling: 1596 }),
    ).toBe(44);
  });

  describe("alone, with no nearest scroll to follow (#353)", () => {
    /* Held at the row's top, [1560, 1626], the sentence's foot is 30 under the ceiling. */
    const low = { top: 1560, bottom: 1626, rowTop: 1560, floor: 1056, ceiling: 1596 };

    it("lifts a held sentence's foot to the ceiling, the tap still in it", () => {
      expect(inViewShift({ ...low, tap: 1580 })).toBe(0);
      expect(inViewShift({ ...low, tap: 1580, alone: true })).toBe(30);
    });

    it("leaves a held sentence that fits at the row's top", () => {
      expect(inViewShift({ ...row, tap: 1220, alone: true })).toBe(0);
    });

    it("puts a held sentence back at the row's top when a line went above it", () => {
      expect(inViewShift({ ...row, top: 1144, bottom: 1210, tap: 1220, alone: true })).toBe(-40);
    });

    it("puts a held sentence taller than the room at the floor, its first words in view", () => {
      const tall = { top: 1100, bottom: 1700, rowTop: 1100, floor: 1056, ceiling: 1596 };
      expect(inViewShift({ ...tall, tap: 1300, alone: true })).toBe(44);
    });

    it("moves a sentence that is not held as it does anywhere", () => {
      expect(inViewShift({ ...row, tap: 1580, alone: true })).toBe(-346);
    });
  });
});

describe("commitShift", () => {
  it.each([
    ["no clamp: the line's change", { target: 340, now: 400, end: 5000 }, -60],
    [
      "a full clamp: the browser already put the page at the end",
      { target: 1645, now: 1436, end: 1436 },
      0,
    ],
    ["a partial clamp: only what the clamp left", { target: 1616, now: 1645, end: 1645 }, -29],
    ["a second hold builds on the first's scroll", { target: 340, now: 360, end: 5000 }, -20],
    ["a move to the top inside the commit is undone", { target: 916, now: 0, end: 5000 }, 916],
    ["a line appearing at the end: the end has grown", { target: 1696, now: 1636, end: 1696 }, 60],
    ["a target past the end goes to the end", { target: 3000, now: 2000, end: 2500 }, 500],
    [
      "a page already past its end: the cap adds no movement",
      { target: 1500, now: 1584, end: 1384 },
      -84,
    ],
    ["within half a pixel", { target: 400.4, now: 400, end: 5000 }, 0],
  ])("%s", (_name, input, expected) => {
    expect(commitShift(input)).toBe(expected);
  });
});

describe("scrollEndOf", () => {
  it("is the page's height less the window's", () => {
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(2000);
    Object.defineProperty(window, "innerHeight", { value: 700, configurable: true });
    expect(scrollEndOf(null)).toBe(1300);
  });

  it("is a panel body's height less its own view, not the window's", () => {
    const body = document.createElement("div");
    vi.spyOn(body, "scrollHeight", "get").mockReturnValue(900);
    vi.spyOn(body, "clientHeight", "get").mockReturnValue(600);
    Object.defineProperty(window, "innerHeight", { value: 700, configurable: true });
    expect(scrollEndOf(body)).toBe(300);
  });

  it("is never below 0", () => {
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(300);
    Object.defineProperty(window, "innerHeight", { value: 700, configurable: true });
    expect(scrollEndOf(null)).toBe(0);
  });
});

describe("roomOf", () => {
  const row = document.createElement("div");

  it("is the row's scroll margins on the page", () => {
    vi.spyOn(window, "getComputedStyle").mockReturnValue({
      scrollMarginTop: "56px",
      scrollMarginBottom: "100px",
    } as CSSStyleDeclaration);
    expect(roomOf(row, null)).toEqual({ clearance: 56, ceiling: window.innerHeight - 100 });
  });

  it("adds the body's edges and scroll padding in a sheet's body", () => {
    const body = document.createElement("div");
    box(body, 100, 700);
    vi.spyOn(window, "getComputedStyle").mockImplementation(((element: Element) =>
      element === body
        ? { scrollPaddingTop: "8px", scrollPaddingBottom: "120px" }
        : { scrollMarginTop: "44px", scrollMarginBottom: "10px" }) as never);
    expect(roomOf(row, body)).toEqual({ clearance: 152, ceiling: 570 });
  });

  it("reads what the browser leaves unset as 0", () => {
    const body = document.createElement("div");
    box(body, 60, 600);
    expect(roomOf(row, null)).toEqual({ clearance: 0, ceiling: window.innerHeight });
    expect(roomOf(row, body)).toEqual({ clearance: 60, ceiling: 600 });
  });
});
