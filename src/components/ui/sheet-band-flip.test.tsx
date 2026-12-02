import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { Sheet, SheetPresence } from "@/components/ui/sheet";
import { WIDE_QUERY } from "@/lib/hooks/use-wide-screen";

/* A screen that can be resized across 1024px, as a window or a fold is. */
function stubScreen(wide: boolean) {
  let matches = wide;
  const listeners = new Set<() => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return query === WIDE_QUERY && matches;
    },
    media: query,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  }));
  return (next: boolean) => {
    matches = next;
    for (const listener of listeners) listener();
  };
}

/* The drag measures its velocity by this clock, which jsdom's frames do not move. */
let now = 0;
beforeEach(() => {
  now = 0;
  const real = performance.now.bind(performance);
  vi.spyOn(performance, "now").mockImplementation(() => real() + now);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(600);
  Object.defineProperty(HTMLElement.prototype, "setPointerCapture", {
    configurable: true,
    value: vi.fn(),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/* The real spring, so the exit can be watched. */
function realSpring() {
  MotionGlobalConfig.skipAnimations = false;
  onTestFinished(() => {
    MotionGlobalConfig.skipAnimations = true;
  });
}

/* The panel's transform at each drawn frame for `ms`. */
async function frames(
  panel: HTMLElement,
  ms: number,
): Promise<{ transform: string; opacity: string }[]> {
  const seen: { transform: string; opacity: string }[] = [];
  const observer = new MutationObserver(() => {
    seen.push({ transform: panel.style.transform, opacity: panel.style.opacity });
  });
  observer.observe(panel, { attributes: true, attributeFilter: ["style"] });
  await new Promise((resolve) => setTimeout(resolve, ms));
  observer.disconnect();
  return seen;
}

async function atRest(panel: HTMLElement) {
  await waitFor(
    () => {
      expect(panel.style.transform).toBe("none");
      expect(panel.style.opacity).toBe("1");
    },
    { timeout: 3000 },
  );
}

function Harness() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(false);
        }}
      >
        Shut
      </button>
      <SheetPresence>
        {open ? (
          <Sheet
            label="Edit"
            title="Edit"
            onClose={() => {
              setOpen(false);
            }}
          >
            <p>Body</p>
          </Sheet>
        ) : null}
      </SheetPresence>
    </>
  );
}

describe.each([
  ["below lg to from lg", false],
  ["from lg to below lg", true],
] as const)("a sheet whose screen crosses lg while it opens (%s)", (_name, startsWide) => {
  it("still comes to rest, and still leaves", async () => {
    const resize = stubScreen(startsWide);
    render(<Harness />);
    const panel = screen.getByRole("dialog", { name: "Edit" });
    // Mid-flight: the first frame has not been drawn.
    act(() => {
      resize(!startsWide);
    });
    await waitFor(() => {
      expect(panel.style.transform).toBe("none");
      expect(panel.style.opacity).toBe("1");
    });

    act(() => {
      screen.getByRole("button", { name: "Shut" }).click();
    });
    act(() => {
      resize(startsWide);
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Edit" })).toBeNull();
    });
  });
});

describe("a sheet that leaves after the screen crossed lg", () => {
  it("opened wide and thrown down once narrow, keeps going down as it fades", async () => {
    realSpring();
    const resize = stubScreen(true);
    render(<Harness />);
    const panel = screen.getByRole("dialog", { name: "Edit" });
    await atRest(panel);
    act(() => {
      resize(false);
    });
    const handle = screen.getByText("Edit", { selector: "p" }).closest(".touch-none");
    if (!(handle instanceof HTMLElement)) throw new Error("no drag handle");

    fireEvent.pointerDown(handle, { pointerId: 1, isPrimary: true, clientY: 100 });
    for (const [y, step] of [
      [130, 100],
      [350, 100],
      [510, 16],
    ] as const) {
      now += step;
      fireEvent.pointerMove(panel, { pointerId: 1, clientY: y });
    }
    const drawn = frames(panel, 200);
    fireEvent.pointerUp(panel, { pointerId: 1, clientY: 510 });
    const offsets = (await drawn)
      .map((frame) => /translateY\((-?[\d.]+)px\)/.exec(frame.transform)?.[1])
      .filter((offset) => offset !== undefined)
      .map(Number);
    expect(offsets.length).toBeGreaterThan(2);
    // Thrown down it never flies back up toward rest (the spring may settle
    // a few px short of where it overshot).
    const first = offsets[0] ?? Infinity;
    expect(Math.min(...offsets)).toBeGreaterThanOrEqual(first);
    expect(offsets.at(-1)).toBeGreaterThan(first + 50);
  });

  it("opened narrow and cancelled once wide, scales and fades rather than slides", async () => {
    realSpring();
    const resize = stubScreen(false);
    render(<Harness />);
    const panel = screen.getByRole("dialog", { name: "Edit" });
    await atRest(panel);
    act(() => {
      resize(true);
    });
    const drawn = frames(panel, 150);
    act(() => {
      screen.getByRole("button", { name: "Shut" }).click();
    });
    const seen = await drawn;
    expect(seen.some((frame) => /scale\(0\.9\d*\)/.test(frame.transform))).toBe(true);
    expect(seen.some((frame) => frame.transform.includes("translateY"))).toBe(false);
    expect(seen.some((frame) => Number(frame.opacity) < 1)).toBe(true);
  });
});
