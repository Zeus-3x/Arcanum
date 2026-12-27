import { type RefObject, useEffect, useRef, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

// The same width as in globals.css, where the card details stop being a sheet over the page.
const PHONE = "(max-width: 899px)";
const subscribe = (onChange: () => void) => {
  const query = window.matchMedia(PHONE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

/** Whether the card details cover the page. What is behind them must not take the keyboard's focus. */
export function useCovered(open: boolean): boolean {
  const phone = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(PHONE).matches,
    () => false,
  );
  return open && phone;
}

/** Closes the details and goes back to what opened them. */
export function closeSheet(
  close: () => void,
  opener: RefObject<Element | null>,
) {
  // Nothing behind the details can be focused until they are gone.
  flushSync(close);
  if (opener.current instanceof HTMLElement) opener.current.focus();
}

/**
 * Buttons go away with the card they belong to, which would send keyboard users back to the top of the page. They
 * continue from the card details, or else from the part of the deck builder they are in.
 */
export function useKeptFocus() {
  const last = useRef<Element>(null);
  useEffect(() => {
    const remember = ({ target }: FocusEvent) => {
      last.current = target instanceof Element ? target : null;
    };
    document.addEventListener("focusin", remember);
    return () => document.removeEventListener("focusin", remember);
  }, []);
  useEffect(() => {
    if (!last.current || last.current.isConnected) return;
    last.current = null;
    if (document.activeElement !== document.body) return;
    // A wide screen has no button for the deck itself, as it is always there.
    [
      ...document.querySelectorAll<HTMLElement>(
        ".details, .places [aria-current]",
      ),
    ]
      .sort(
        (a, b) => Number(b.matches(".details")) - Number(a.matches(".details")),
      )
      .find((element) => element.checkVisibility())
      ?.focus({ preventScroll: true });
  });
}
