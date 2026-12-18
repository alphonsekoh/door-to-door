// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { heldForRow, holdAnchoring } from "@/lib/anchoring";

const anchor = (element: HTMLElement) => element.style.getPropertyValue("overflow-anchor");

describe("holdAnchoring", () => {
  it("switches the page's <html> and <body> both, and brings both back (D-315-12)", () => {
    const row = holdAnchoring(document.documentElement, "row");
    const line = holdAnchoring(document.documentElement, "line");
    expect(anchor(document.documentElement)).toBe("none");
    expect(anchor(document.body)).toBe("none");
    row();
    expect(anchor(document.body)).toBe("none");
    line();
    expect(anchor(document.documentElement)).toBe("");
    expect(anchor(document.body)).toBe("");
  });

  it("leaves <body> alone for a panel's body", () => {
    const element = document.createElement("div");
    const release = holdAnchoring(element, "line");
    expect(anchor(document.body)).toBe("");
    release();
  });

  it("turns anchoring off until the hold is released", () => {
    const element = document.createElement("div");
    const release = holdAnchoring(element, "row");
    expect(anchor(element)).toBe("none");
    release();
    expect(anchor(element)).toBe("");
  });

  it("keeps it off until the last of several holds, of either kind, is released", () => {
    const element = document.createElement("div");
    const row = holdAnchoring(element, "row");
    const line = holdAnchoring(element, "line");
    const other = holdAnchoring(element, "line");
    row();
    line();
    expect(anchor(element)).toBe("none");
    other();
    expect(anchor(element)).toBe("");
  });

  it("counts a scroller's holds apart from another's", () => {
    const one = document.createElement("div");
    const two = document.createElement("div");
    const release = holdAnchoring(one, "line");
    holdAnchoring(two, "line")();
    expect(anchor(one)).toBe("none");
    expect(anchor(two)).toBe("");
    release();
  });

  it("releases once: a second call takes nothing from another hold", () => {
    const element = document.createElement("div");
    const first = holdAnchoring(element, "line");
    const second = holdAnchoring(element, "line");
    first();
    first();
    expect(anchor(element)).toBe("none");
    second();
    expect(anchor(element)).toBe("");
  });

  it("says whether a row's hold is out, and no line's makes it so", () => {
    const element = document.createElement("div");
    expect(heldForRow(element)).toBe(false);
    const line = holdAnchoring(element, "line");
    expect(heldForRow(element)).toBe(false);
    const row = holdAnchoring(element, "row");
    expect(heldForRow(element)).toBe(true);
    row();
    expect(heldForRow(element)).toBe(false);
    line();
  });
});
