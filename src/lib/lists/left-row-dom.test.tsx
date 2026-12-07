import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { drawnRows, leftRowAttr } from "@/lib/lists/left-row";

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
