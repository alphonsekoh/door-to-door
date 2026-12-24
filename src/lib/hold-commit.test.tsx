// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { joinCommit, rejoinCommit, viewTaken } from "@/lib/hold-commit";

describe("joinCommit", () => {
  it("records the scroll before the commit as its base", () => {
    const page = document.createElement("div");
    const hold = joinCommit(page, 400);
    expect(hold.base).toBe(400);
    hold.leave();
  });

  it("gives a second hold on the same scroller the first's base and target, whatever scroll it read", () => {
    const page = document.createElement("div");
    const first = joinCommit(page, 400);
    first.add(-60);
    const second = joinCommit(page, 340);
    expect(second.base).toBe(400);
    expect(second.add(-20)).toBe(320);
    first.leave();
    second.leave();
  });

  it("adds each change to the target", () => {
    const page = document.createElement("div");
    const hold = joinCommit(page, 400);
    expect(hold.add(60)).toBe(460);
    expect(hold.add(-10)).toBe(450);
    hold.leave();
  });

  it("puts the target where a kept control left the page, for the holds after it", () => {
    const page = document.createElement("div");
    const hold = joinCommit(page, 400);
    hold.add(60);
    expect(hold.put(300)).toBe(300);
    expect(joinCommit(page, 0).add(10)).toBe(310);
    hold.leave();
  });

  it("starts the next commit from its own scroll once the last hold has left", () => {
    const page = document.createElement("div");
    const first = joinCommit(page, 400);
    first.add(60);
    first.leave();
    const next = joinCommit(page, 700);
    expect(next.base).toBe(700);
    expect(next.add(5)).toBe(705);
    next.leave();
  });

  it("counts a hold that leaves twice once, so the commit outlives the other member", () => {
    const page = document.createElement("div");
    const first = joinCommit(page, 400);
    const second = joinCommit(page, 400);
    first.leave();
    first.leave();
    expect(joinCommit(page, 999).base).toBe(400);
    second.leave();
  });

  it("keeps two scrollers apart", () => {
    const page = document.createElement("div");
    const body = document.createElement("div");
    const onPage = joinCommit(page, 400);
    const inBody = joinCommit(body, 20);
    expect(inBody.base).toBe(20);
    expect(inBody.add(5)).toBe(25);
    expect(onPage.add(5)).toBe(405);
    onPage.leave();
    inBody.leave();
  });

  describe("rejoinCommit", () => {
    it("is null where no hold ran", () => {
      expect(rejoinCommit(document.createElement("div"))).toBeNull();
    });

    it("shares the frame with a hold still out, which adds to what it asked for", () => {
      const page = document.createElement("div");
      const below = joinCommit(page, 400);
      const row = rejoinCommit(page);
      expect(row?.base).toBe(400);
      expect(row?.add(-150)).toBe(250);
      row?.leave();
      expect(below.add(-40)).toBe(210);
      below.leave();
    });

    it("adds to the frame of the commit whose last hold has just left", () => {
      const page = document.createElement("div");
      const line = joinCommit(page, 400);
      line.add(-40);
      line.leave();
      const row = rejoinCommit(page);
      expect(row?.base).toBe(400);
      expect(row?.add(-150)).toBe(210);
      row?.leave();
    });

    it("is over once the microtasks run: the next commit starts from its own scroll", async () => {
      const page = document.createElement("div");
      joinCommit(page, 400).leave();
      await Promise.resolve();
      expect(rejoinCommit(page)).toBeNull();
      expect(joinCommit(page, 700).base).toBe(700);
    });

    it("leaves a newer commit alone when the older one's microtask runs", async () => {
      const page = document.createElement("div");
      joinCommit(page, 400).leave();
      const next = joinCommit(page, 700);
      await Promise.resolve();
      expect(joinCommit(page, 0).base).toBe(700);
      next.leave();
    });

    it("is null once a press's focus has taken the view, and only on that scroller", () => {
      const page = document.createElement("div");
      const panel = document.createElement("div");
      const onPage = joinCommit(page, 400);
      const inPanel = joinCommit(panel, 50);
      viewTaken(page);
      expect(rejoinCommit(page)).toBeNull();
      expect(rejoinCommit(panel)?.base).toBe(50);
      onPage.leave();
      inPanel.leave();
    });

    it("does not carry a taken view into a commit that starts after it, nor mark one not begun", async () => {
      const page = document.createElement("div");
      viewTaken(page);
      joinCommit(page, 400).leave();
      expect(rejoinCommit(page)?.base).toBe(400);
      viewTaken(page);
      await Promise.resolve();
      joinCommit(page, 700).leave();
      expect(rejoinCommit(page)?.base).toBe(700);
    });

    it("ends again when the rejoined hold leaves", async () => {
      const page = document.createElement("div");
      joinCommit(page, 400).leave();
      rejoinCommit(page)?.leave();
      await Promise.resolve();
      expect(joinCommit(page, 50).base).toBe(50);
    });
  });
});
