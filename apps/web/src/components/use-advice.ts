import { useEffect, useState } from "react";

/** Quick edits in a row are looked at once, as advice takes the server a moment. */
export const SETTLE = 400;

export interface Advice<T> {
  /** The last answer, or why there is none. Undefined until the first one arrives. */
  advice: T | { message: string } | undefined;
  /** Whether that answer is about the deck as it is now. Older advice must not be used. */
  isCurrent: boolean;
  /** Asks again. Only there if the server could not be reached. */
  retry: (() => void) | undefined;
}

/** Advice from the server, once it is `open`. It asks again after every change to the deck. */
export function useAdvice<T extends object>(
  url: string,
  revision: number,
  open = true,
): Advice<T> {
  const [found, setFound] = useState<{
    advice: T | { message: string };
    failed: boolean;
    url: string;
    asked: string;
  }>();
  const [attempt, setAttempt] = useState(0);
  const asked = `${url} ${revision} ${attempt}`;
  const last = found?.url === url ? found : undefined;
  const wait = last && !last.failed ? SETTLE : 0;
  useEffect(() => {
    if (!open || last?.asked === asked) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error(`Status ${response.status}`);
        const advice: T | { message: string } = await response.json();
        setFound({ advice, failed: false, url, asked });
      } catch {
        if (controller.signal.aborted) return;
        const advice = { message: "Could not check the cards." };
        setFound({ advice, failed: true, url, asked });
      }
    }, wait);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, url, asked, last?.asked, wait]);
  const isCurrent = open && last?.asked === asked;
  return {
    advice: open ? last?.advice : undefined,
    isCurrent,
    retry:
      isCurrent && last?.failed ? () => setAttempt((n) => n + 1) : undefined,
  };
}
