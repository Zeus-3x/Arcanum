import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { useAdvice } from "./use-advice.ts";

/**
 * One kind of advice about a deck. After an edit, the old advice stays in place until the new arrives, so that the
 * page does not jump, but it cannot be used.
 */
export function AdviceSection<T extends object>({
  title,
  url,
  revision,
  saving,
  summary,
  children,
}: {
  title: string;
  url: string;
  revision: number;
  saving: boolean;
  /** Read out loud by screen readers when it changes. */
  summary: (view: T) => ReactNode;
  children: (view: T) => ReactNode;
}) {
  const { advice, isCurrent, retry } = useAdvice<T>(url, revision);
  const waiting = saving || !isCurrent;
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // The pressed button stops working or goes away, so keyboard users continue from the heading.
  useLayoutEffect(() => {
    if (waiting && list.current?.contains(document.activeElement))
      heading.current?.focus({ preventScroll: true });
  }, [waiting]);
  const view = advice && !("message" in advice) ? advice : undefined;
  return (
    <section className="problems" aria-label={title}>
      <h2 ref={heading} tabIndex={-1}>
        {title}
      </h2>
      <div role="status">
        {!advice && <p className="note">Looking…</p>}
        {advice && "message" in advice && <p>{advice.message}</p>}
        {view && summary(view)}
      </div>
      {retry && (
        <button type="button" onClick={retry}>
          Try again
        </button>
      )}
      <div ref={list} className="advice" inert={waiting}>
        {view && children(view)}
      </div>
    </section>
  );
}

const FEW = 3;

/** The first few of a list, and a button for the rest. */
export function FirstFew<T>({
  items,
  what,
  children,
}: {
  items: readonly T[];
  /** Such as "cards", for the button. */
  what: string;
  children: (items: readonly T[]) => ReactNode;
}) {
  const [all, setAll] = useState(false);
  return (
    <>
      {children(all ? items : items.slice(0, FEW))}
      {items.length > FEW && (
        <button
          type="button"
          className="more"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? "Show fewer" : `Show all ${items.length} ${what}`}
        </button>
      )}
    </>
  );
}
