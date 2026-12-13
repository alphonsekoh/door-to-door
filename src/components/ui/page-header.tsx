import type { ReactNode, Ref } from "react";
import { type Back, type BackAction, BackButton, BackLink } from "@/components/ui/back-link";

type PageHeaderProps = {
  /* A node, so the app's own words can keep a hyphenated one whole. */
  title: ReactNode;
  subtitle?: string | undefined;
  /* The screen this one was reached from. An installed iPhone app has no
     browser back button, so a child screen must offer its own way out. */
  back?: Back | BackAction | undefined;
  /* One row, as iOS titles a form: the way back, then the title centred
     with the subtitle under it. For a screen whose content has to start
     high, like the recording form above the pinned Save. */
  inline?: boolean;
  /* The title stands in for one the screen has yet to learn, as the block
     screen's does until the session answers. Held to one line, as a short
     block name is: two lines tall at large text, it gave one back as the
     block's name arrived, and the form jumped under a tap. */
  standIn?: boolean;
  /* For a screen that changes in place, where no route change is announced:
     the heading can be handed focus, which reads it out. */
  titleRef?: Ref<HTMLHeadingElement> | undefined;
};

function WayBack({ back }: { back: Back | BackAction | undefined }) {
  if (back === undefined) return null;
  return "onBack" in back ? <BackButton {...back} /> : <BackLink {...back} />;
}

export function PageHeader({
  title,
  subtitle,
  back,
  inline = false,
  standIn = false,
  titleRef,
}: PageHeaderProps) {
  /* A heading focused by script is not a control: no ring. */
  const focusable = titleRef === undefined ? {} : { ref: titleRef, tabIndex: -1 };
  const noRing = titleRef === undefined ? "" : " focus:outline-none";
  const lines = standIn ? "truncate" : "text-balance break-words";
  if (inline) {
    return (
      /* A container, so the subtitle can move by how many reader-rems the
         row is wide, which is the text size and the screen together.
         The empty right column only centres the title: when the row is
         short of room it gives way first, so the title is never squeezed
         to nothing between two fixed columns. The way back keeps the room
         its chevron needs, or 44px, and no more: held at twice that at the
         largest text, it wrapped "Record a visit" onto a second line.
         The 13em queries are in reader-rems: a container query's em is the
         container's font size, which is the body's. They name the header
         (/head): the way back's cell is a container too, and an unnamed
         query inside it would measure that narrow cell, not the header.
         Only while stacked is the way back a 44px target on the title's
         row; held at 2.75 reader-rems it alone set that row, and the
         street's came on top of it. Side by side it keeps 2.75rem. The
         cell is a flex box so the link is not set on a text line, whose
         spacing would pad the cell and lift the chevron off the title. */
      <header className="@container/head mb-3">
        <div className="grid min-h-11 grid-cols-[minmax(max(44px,--spacing(7)),1fr)_minmax(0,auto)_minmax(0,1fr)] items-center gap-x-2">
          {/* A container, so the back label gives way to the chevron alone
              when large text leaves the title too little room. */}
          <div
            className={`@container flex min-w-0 self-center ${
              subtitle ? "row-span-2 @max-[13em]/head:row-span-1" : ""
            } @max-[13em]/head:*:min-h-[44px]`}
          >
            <WayBack back={back} />
          </div>
          <h1
            {...focusable}
            className={`col-start-2 row-start-1 min-w-0 text-center text-title font-semibold ${lines}${noRing}`}
          >
            {title}
          </h1>
          {/* One line however long the street, so the header is as tall
              for the stand-in as for the street that replaces it: a
              second line for one and not the other moved the form under a
              press (#199). Under 13 reader-rems the column beside the
              title cannot hold a street of 20 letters, so the street takes
              the row under the title and the way back, in full width. */}
          {subtitle ? (
            <p className="col-start-2 row-start-2 min-w-0 truncate text-center text-caption text-foreground-muted @max-[13em]/head:col-span-3 @max-[13em]/head:col-start-1">
              {subtitle}
            </p>
          ) : null}
        </div>
      </header>
    );
  }
  return (
    <header className="mb-5">
      <WayBack back={back} />
      {/* A session's title is whatever an admin typed, and a member's page
          is subtitled with their email: a long word breaks rather than push
          the screen sideways. */}
      <h1 {...focusable} className={`text-heading font-semibold ${lines}${noRing}`}>
        {title}
      </h1>
      {subtitle ? (
        <p className="mt-1 text-body break-words text-foreground-muted">{subtitle}</p>
      ) : null}
    </header>
  );
}
