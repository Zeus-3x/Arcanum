import { useEffect, useState } from "react";

/**
 * Advice about a deck from the server, once it is `open`. It asks again after every change to the deck. Undefined
 * while it is on its way, as old advice must not be used on a changed deck.
 */
export function useAdvice<T extends object>(
  url: string,
  revision: number,
  open: boolean,
): T | { message: string } | undefined {
  const [found, setFound] = useState<{
    advice: T | { message: string };
    asked: string;
  }>();
  const asked = `${url} ${revision}`;
  useEffect(() => {
    if (!open) {
      setFound(undefined);
      return;
    }
    const controller = new AbortController();
    (async () => {
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error(`Status ${response.status}`);
        setFound({ advice: await response.json(), asked });
      } catch {
        if (!controller.signal.aborted)
          setFound({
            advice: {
              message: "Could not check the cards. Close this and try again.",
            },
            asked,
          });
      }
    })();
    return () => controller.abort();
  }, [open, url, asked]);
  return open && found?.asked === asked ? found.advice : undefined;
}
