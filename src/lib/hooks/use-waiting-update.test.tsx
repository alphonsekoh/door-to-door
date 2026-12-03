import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useWaitingUpdate } from "@/lib/hooks/use-waiting-update";

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubServiceWorker(waiting: boolean, controller: object | null = {}) {
  const postMessage = vi.fn();
  const worker = { postMessage } as unknown as ServiceWorker;
  const registration = {
    waiting: waiting ? worker : null,
    installing: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  const serviceWorker = {
    controller,
    ready: Promise.resolve(registration),
    addEventListener: vi.fn(),
  };
  Object.defineProperty(navigator, "serviceWorker", { value: serviceWorker, configurable: true });
  return { postMessage, serviceWorker, worker };
}

describe("useWaitingUpdate", () => {
  it("finds a worker installed behind the one in charge", async () => {
    const { worker } = stubServiceWorker(true);
    const { result } = renderHook(() => useWaitingUpdate(() => Promise.resolve(false)));
    await waitFor(() => {
      expect(result.current.waiting).toBe(worker);
    });
  });

  it("finds nothing on a first install, or with no worker waiting", async () => {
    const { serviceWorker } = stubServiceWorker(true, null);
    const { result } = renderHook(() => useWaitingUpdate(() => Promise.resolve(false)));
    await act(() => serviceWorker.ready.then(() => undefined));
    expect(result.current.waiting).toBeNull();
  });

  it("finds nothing in a browser without service workers", async () => {
    Reflect.deleteProperty(navigator, "serviceWorker");
    const { result } = renderHook(() => useWaitingUpdate(() => Promise.resolve(false)));
    await act(() => Promise.resolve());
    expect(result.current.waiting).toBeNull();
  });

  it("switches and reloads when the member updates, once nothing is being sent", async () => {
    const { postMessage, serviceWorker } = stubServiceWorker(true);
    const reload = vi.fn();
    const { result } = renderHook(() => useWaitingUpdate(() => Promise.resolve(false), reload));
    await waitFor(() => {
      expect(result.current.waiting).not.toBeNull();
    });

    await act(() => result.current.update());

    expect(postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
    expect(serviceWorker.addEventListener).toHaveBeenCalledWith("controllerchange", reload, {
      once: true,
    });
    expect(result.current.blockedBySync).toBe(false);
  });

  it("holds off, and posts nothing, while records are being sent", async () => {
    const { postMessage } = stubServiceWorker(true);
    const hasUnsynced = vi.fn(() => Promise.resolve(true));
    const { result } = renderHook(() => useWaitingUpdate(hasUnsynced, vi.fn()));
    await waitFor(() => {
      expect(result.current.waiting).not.toBeNull();
    });

    await act(() => result.current.update());

    expect(result.current.blockedBySync).toBe(true);
    expect(postMessage).not.toHaveBeenCalled();
  });

  it("does nothing when asked to update with no worker waiting", async () => {
    const { postMessage } = stubServiceWorker(false);
    const hasUnsynced = vi.fn(() => Promise.resolve(false));
    const { result } = renderHook(() => useWaitingUpdate(hasUnsynced, vi.fn()));
    await act(() => result.current.update());
    expect(hasUnsynced).not.toHaveBeenCalled();
    expect(postMessage).not.toHaveBeenCalled();
  });

  it("never starts watching if it unmounts before the worker is ready", async () => {
    const { serviceWorker } = stubServiceWorker(false);
    const registration = await serviceWorker.ready;
    let ready: (value: unknown) => void = () => undefined;
    Object.assign(serviceWorker, { ready: new Promise((resolve) => (ready = resolve)) });
    const { unmount } = renderHook(() => useWaitingUpdate(() => Promise.resolve(false)));
    unmount();
    await act(async () => {
      ready(registration);
      await Promise.resolve();
    });
    expect(registration.addEventListener).not.toHaveBeenCalled();
  });

  it("stops watching when it unmounts", async () => {
    const { serviceWorker } = stubServiceWorker(false);
    const registration = await serviceWorker.ready;
    const { unmount } = renderHook(() => useWaitingUpdate(() => Promise.resolve(false)));
    await waitFor(() => {
      expect(registration.addEventListener).toHaveBeenCalled();
    });
    unmount();
    expect(registration.removeEventListener).toHaveBeenCalled();
  });
});
