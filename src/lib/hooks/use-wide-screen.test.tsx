import { act, renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WIDE_QUERY, useWideScreen } from "@/lib/hooks/use-wide-screen";

afterEach(() => {
  vi.unstubAllGlobals();
});

/* A media query list that can be flipped. */
function stubMedia(initial: boolean) {
  let matches = initial;
  const listeners = new Set<() => void>();
  const list = {
    get matches() {
      return matches;
    },
    addEventListener: vi.fn((_type: string, listener: () => void) => listeners.add(listener)),
    removeEventListener: vi.fn((_type: string, listener: () => void) => listeners.delete(listener)),
  };
  const matchMedia = vi.fn((_query: string) => list);
  vi.stubGlobal("matchMedia", matchMedia);
  return {
    matchMedia,
    list,
    set(next: boolean) {
      matches = next;
      for (const listener of listeners) listener();
    },
  };
}

describe("useWideScreen", () => {
  it("is false where there is no matchMedia", () => {
    vi.stubGlobal("matchMedia", undefined);
    const { result } = renderHook(() => useWideScreen());
    expect(result.current).toBe(false);
  });

  it("follows the screen crossing the breakpoint, in both directions", () => {
    const media = stubMedia(false);
    const { result } = renderHook(() => useWideScreen());
    expect(result.current).toBe(false);
    expect(media.matchMedia).toHaveBeenCalledWith(WIDE_QUERY);

    act(() => {
      media.set(true);
    });
    expect(result.current).toBe(true);

    act(() => {
      media.set(false);
    });
    expect(result.current).toBe(false);
  });

  it("stops listening when unmounted", () => {
    const media = stubMedia(true);
    renderHook(() => useWideScreen()).unmount();
    expect(media.list.removeEventListener).toHaveBeenCalledWith("change", expect.any(Function));
  });

  it("renders the phone on the server", () => {
    function Probe() {
      return <p>{String(useWideScreen())}</p>;
    }
    expect(renderToString(<Probe />)).toContain("false");
  });

  it("asks the same width as the lg breakpoint in globals.css", () => {
    const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
    const rem = /--breakpoint-lg:\s*([\d.]+)rem/.exec(css)?.[1];
    expect(rem).toBeDefined();
    expect(WIDE_QUERY).toBe(`(min-width: ${String(rem)}rem)`);
  });
});
