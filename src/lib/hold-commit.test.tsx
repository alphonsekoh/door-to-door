// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { joinCommit } from "@/lib/hold-commit";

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
});
