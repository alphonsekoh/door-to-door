import { afterEach, describe, expect, it, vi } from "vitest";
import { fieldFocused, movedToField, onScreen, stillAt } from "@/lib/still-at";

/* jsdom lays nothing out; its screen is 768px tall. */
function control(top: number, height = 44) {
  const button = document.createElement("button");
  document.body.append(button);
  vi.spyOn(button, "getBoundingClientRect").mockReturnValue(
    DOMRect.fromRect({ y: top, width: 300, height }),
  );
  return button;
}

function field() {
  const notes = document.createElement("textarea");
  document.body.append(notes);
  return notes;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("stillAt", () => {
  it("is still at a control on screen while nothing else has focus", () => {
    expect(document.activeElement).toBe(document.body);
    expect(stillAt(control(400))).toBe(true);
  });

  it("is still at a control that kept the tap's focus", () => {
    const button = control(400);
    button.focus();
    expect(stillAt(button)).toBe(true);
  });

  it("counts a control only partly on screen, at either edge", () => {
    expect(stillAt(control(-43))).toBe(true);
    expect(stillAt(control(767))).toBe(true);
  });

  it("has moved on once the control is scrolled off either edge", () => {
    expect(stillAt(control(-1500))).toBe(false);
    expect(stillAt(control(-44))).toBe(false);
    expect(stillAt(control(768))).toBe(false);
  });

  it("has moved on once focus is in another field, though the control is on screen", () => {
    const button = control(400);
    field().focus();
    expect(stillAt(button)).toBe(false);
  });

  it("has moved on once another control has taken focus", () => {
    const button = control(400);
    const other = document.createElement("button");
    document.body.append(other);
    other.focus();
    expect(stillAt(button)).toBe(false);
  });
});

describe("onScreen", () => {
  it("is whether any of a control is in the viewport, whoever has focus", () => {
    field().focus();
    expect(onScreen(control(400))).toBe(true);
    expect(onScreen(control(-43))).toBe(true);
    expect(onScreen(control(-44))).toBe(false);
    expect(onScreen(control(768))).toBe(false);
  });
});

describe("movedToField", () => {
  it("is when focus went into a field since the press", () => {
    const button = control(400);
    button.focus();
    const notes = field();
    notes.focus();
    expect(movedToField(button)).toBe(true);
  });

  it.each(["input", "select", "div"])("counts a %s that can be typed in", (tag) => {
    const other = document.createElement(tag);
    if (tag === "div") other.setAttribute("contenteditable", "true");
    document.body.append(other);
    other.focus();
    expect(movedToField(null)).toBe(true);
  });

  it("is not when the field already had focus at the press", () => {
    const notes = field();
    notes.focus();
    expect(movedToField(notes)).toBe(false);
  });

  it("is not for focus on a button, the page, or an element that is not editable", () => {
    const button = control(400);
    button.focus();
    expect(movedToField(null)).toBe(false);
    button.blur();
    expect(movedToField(null)).toBe(false);
    const off = document.createElement("div");
    off.setAttribute("contenteditable", "false");
    off.tabIndex = -1;
    document.body.append(off);
    off.focus();
    expect(movedToField(null)).toBe(false);
  });

  it.each([
    ["a dialog", '<div role="dialog">'],
    ["a confirmation", '<div role="alertdialog">'],
    ["an inert page", "<div inert>"],
  ])("is not for a field in %s, which a closing sheet keeps focused", (_name, open) => {
    const wrap = document.createElement("div");
    wrap.innerHTML = `${open}<textarea></textarea></div>`;
    document.body.append(wrap);
    wrap.querySelector("textarea")?.focus();
    // jsdom does not refuse focus inside [inert]; the rule must hold either way.
    expect(movedToField(null)).toBe(false);
  });
});

describe("fieldFocused", () => {
  it("is true for a focused text field, false for the page and for a button", () => {
    expect(fieldFocused()).toBe(false);
    const button = control(0);
    button.focus();
    expect(fieldFocused()).toBe(false);
    field().focus();
    expect(fieldFocused()).toBe(true);
  });
});
