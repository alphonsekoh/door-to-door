import type { ReactNode } from "react";

/*
 * A busy button's words, held at the larger of the idle and busy ones, so a
 * press never reflows its row (#341). The held copy is CSS only, so the
 * button has one name. The same two spans in both states: never remounted.
 */
export function BusyLabel({
  busy,
  label,
  busyLabel,
  className = "",
  children,
}: {
  busy: boolean;
  label: string;
  busyLabel: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <span
      className={`hold-text items-center ${className}`.trim()}
      data-hold={busy ? label : busyLabel}
    >
      <span>
        {busy ? (
          busyLabel
        ) : (
          <>
            {label}
            {children}
          </>
        )}
      </span>
    </span>
  );
}
