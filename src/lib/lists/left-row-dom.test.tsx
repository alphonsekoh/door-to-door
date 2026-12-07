import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { drawnRows, groupOf, leftRowAttr, leftRowElement } from "@/lib/lists/left-row";

afterEach(cleanup);

function Doors() {
  return (
    <ul>
      <li {...leftRowAttr("list", "d1")}>
        <div {...leftRowAttr("list:d1", "n1")}>one</div>
      </li>
      <li {...leftRowAttr("list", "d2")}>
        <div {...leftRowAttr("list:d2", "n2")}>two</div>
        <div {...leftRowAttr("list:d2", "n3")} data-testid="n3">
          three
        </div>
      </li>
      <li data-left-list="list">no key</li>
      <li data-testid="loose">loose</li>
    </ul>
  );
}

describe("drawnRows", () => {
  it("lists the rows of exactly that list, in document order", () => {
    render(<Doors />);
    expect(drawnRows("list")).toEqual(["d1", "d2"]);
    expect(drawnRows("list:d2")).toEqual(["n2", "n3"]);
    expect(drawnRows("list:d")).toEqual([]);
  });
});

describe("groupOf", () => {
  it("finds the row a row is drawn inside, with its place among its list", () => {
    render(<Doors />);
    expect(leftRowElement("list:d2", "n3")).toBe(screen.getByTestId("n3"));
    expect(groupOf(screen.getByTestId("n3"))).toEqual({
      list: "list",
      id: "d2",
      at: 1,
      drawn: ["d1", "d2"],
    });
  });

  it("is null for a row that is inside no other", () => {
    const { getByTestId } = render(<Doors />);
    expect(groupOf(getByTestId("loose"))).toBeNull();
    expect(groupOf(document.body)).toBeNull();
  });

  it("is null inside a marker that names no row", () => {
    const { getByTestId } = render(
      <div data-left-list="list">
        <p data-testid="p">x</p>
      </div>,
    );
    expect(groupOf(getByTestId("p"))).toBeNull();
  });
});
