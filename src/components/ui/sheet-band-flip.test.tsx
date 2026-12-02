import { act, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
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

afterEach(() => {
  vi.unstubAllGlobals();
});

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
