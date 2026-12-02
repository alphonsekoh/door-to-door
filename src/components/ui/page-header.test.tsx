import { createRef } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PageHeader } from "@/components/ui/page-header";

describe("PageHeader", () => {
  it("renders the title as the page heading", () => {
    render(<PageHeader title="Active session" />);
    expect(screen.getByRole("heading", { level: 1, name: "Active session" })).toBeInTheDocument();
  });

  it("renders the subtitle when given", () => {
    render(<PageHeader title="History" subtitle="Sessions you have recorded." />);
    expect(screen.getByText("Sessions you have recorded.")).toBeInTheDocument();
  });

  it("takes its title as words in elements of their own", () => {
    render(
      <PageHeader
        title={
          <>
            <span className="whole-word">Follow-up</span> list
          </>
        }
      />,
    );
    const heading = screen.getByRole("heading", { level: 1, name: "Follow-up list" });
    expect(heading.firstElementChild).toHaveTextContent("Follow-up");
  });

  it("hands its heading to a ref, focusable by script and without a ring, only when asked", () => {
    const ref = createRef<HTMLHeadingElement>();
    const { rerender } = render(<PageHeader title="Blk 1" inline titleRef={ref} />);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(ref.current).toBe(heading);
    expect(heading).toHaveAttribute("tabindex", "-1");
    expect(heading).toHaveClass("focus:outline-none");
    rerender(<PageHeader title="Blk 1" titleRef={ref} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAttribute("tabindex", "-1");
    rerender(<PageHeader title="Blk 1" />);
    expect(screen.getByRole("heading", { level: 1 })).not.toHaveAttribute("tabindex");
  });

  it("omits the subtitle element entirely when not given", () => {
    const { container } = render(<PageHeader title="History" />);
    expect(container.querySelector("p")).toBeNull();
  });
});

describe("PageHeader back link", () => {
  it("offers a way back to the screen it came from", () => {
    render(<PageHeader title="Blk 123" back={{ href: "/", label: "Session" }} />);
    const link = screen.getByRole("link", { name: "Back to Session" });
    expect(link).toHaveAttribute("href", "/");
  });

  it("has none on a top-level screen", () => {
    render(<PageHeader title="History" />);
    expect(screen.queryByRole("link")).toBeNull();
  });
});

describe("PageHeader, inline", () => {
  it("keeps the title, the subtitle and the way back, on one row", () => {
    render(
      <PageHeader
        title="Blk 123"
        subtitle="Ang Mo Kio Ave 3"
        back={{ href: "/", label: "Session" }}
        inline
      />,
    );
    const heading = screen.getByRole("heading", { level: 1, name: "Blk 123" });
    expect(screen.getByText("Ang Mo Kio Ave 3")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Back to Session" });
    expect(link).toHaveAttribute("href", "/");
    // Side by side on the title row, not stacked as a large title is.
    expect(heading.parentElement).toHaveClass("grid");
    // The label gives way to the chevron alone where the row is too tight,
    // and the link is still named for where it goes.
    expect(screen.getByText("Session")).toHaveClass("@max-[6.5rem]:sr-only");
  });

  it("spans the way back over two rows only when there is a subtitle to stack", () => {
    const { rerender } = render(
      <PageHeader
        title="Blk 123"
        subtitle="Ang Mo Kio Ave 3"
        back={{ href: "/", label: "S" }}
        inline
      />,
    );
    const cell = () => screen.getByRole("link", { name: "Back to S" }).parentElement;
    expect(cell()).toHaveClass("row-span-2", "@max-[13em]/head:row-span-1");
    // The 44px hold is the header's width query, not the narrow cell's own,
    // so side by side the way back keeps its 2.75rem; and the cell is flex.
    expect(cell()).toHaveClass("flex", "@max-[13em]/head:*:min-h-[44px]");
    expect(cell()?.className).not.toMatch(/(^|\s)@max-\[13em\]:/);
    expect(cell()?.closest("header")).toHaveClass("@container/head");
    rerender(<PageHeader title="Blk 123" back={{ href: "/", label: "S" }} inline />);
    expect(cell()).not.toHaveClass("row-span-2");
  });

  it("goes back within the page where there is no screen to link to", async () => {
    const onBack = vi.fn();
    render(<PageHeader title="Blk 123" back={{ label: "All blocks", onBack }} inline />);
    // A button, not a link: the offline shell's blocks are in-page state.
    expect(screen.queryByRole("link")).toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: "All blocks" }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("holds the title centred without a way back, and no subtitle", () => {
    const { container } = render(<PageHeader title="Record a visit" inline />);
    expect(screen.getByRole("heading", { level: 1, name: "Record a visit" })).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
    expect(container.querySelector("p")).toBeNull();
  });

  it("holds a title standing in for one not yet known to one line, and lets a known one wrap", () => {
    const { rerender } = render(
      <PageHeader title="Record a visit" subtitle="One unit at a time." inline standIn />,
    );
    // One line, as the block's name that replaces it is, so nothing below
    // it moves as that name arrives.
    const standIn = screen.getByRole("heading", { level: 1, name: "Record a visit" });
    expect(standIn).toHaveClass("truncate");
    expect(standIn).not.toHaveClass("break-words");

    rerender(<PageHeader title="Blk 123" subtitle="Ang Mo Kio Ave 3" inline />);
    const known = screen.getByRole("heading", { level: 1, name: "Blk 123" });
    expect(known).toHaveClass("break-words");
    expect(known).not.toHaveClass("truncate");
  });
});
