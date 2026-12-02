import { describe, expect, it } from "vitest";
import { addBlocker, createBlocker, pickSummary } from "@/lib/follow-ups/pick";

describe("pickSummary", () => {
  it("reads as a count of households", () => {
    expect(pickSummary(3, 12)).toBe("3 of 12 households ticked");
    expect(pickSummary(1, 1)).toBe("1 of 1 household ticked");
  });
});

describe("createBlocker", () => {
  it("never holds up a door-to-door session", () => {
    expect(createBlocker("regular", "loading", 0, 0)).toBeNull();
  });

  it("says why a follow-up session cannot be created yet", () => {
    expect(createBlocker("follow_up", "loading", 0, 0)).toBe("Loading the follow-up list…");
    expect(createBlocker("follow_up", "error", 0, 0)).toBe("Could not load the follow-up list.");
    expect(createBlocker("follow_up", "ready", 0, 0)).toBe("Nothing on the follow-up list yet.");
    expect(createBlocker("follow_up", "ready", 4, 0)).toBe("Tick at least one household to visit.");
    expect(createBlocker("follow_up", "ready", 4, 1)).toBeNull();
  });

  it("holds a list longer than one request may pick, and says how to go on", () => {
    expect(createBlocker("follow_up", "ready", 230, 200)).toBeNull();
    expect(createBlocker("follow_up", "ready", 230, 201)).toBe(
      "Tick 200 households or fewer. You can add more once it is created.",
    );
  });
});

describe("addBlocker", () => {
  it("asks for a tick, then holds more than one request may add", () => {
    expect(addBlocker(0)).toBe("Tick the households to add.");
    expect(addBlocker(1)).toBeNull();
    expect(addBlocker(200)).toBeNull();
    expect(addBlocker(201)).toBe("Tick 200 households or fewer at a time.");
  });
});
