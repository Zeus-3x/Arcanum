import { isSingleUser } from "./auth/config.ts";

/** The message is for the player. */
export class BusyError extends Error {}

/** Allows a burst, then a steady rate, for each key. */
export function bucket(size: number, perSecond: number) {
  const levels = new Map<string, { left: number; at: number }>();
  return (key: string, cost: number, now = Date.now()): boolean => {
    // Someone whose bucket is full again needs no record.
    if (levels.size > 10_000)
      for (const [other, { left, at }] of levels)
        if (left + ((now - at) / 1000) * perSecond >= size)
          levels.delete(other);
    const last = levels.get(key) ?? { left: size, at: now };
    const left = Math.min(
      size,
      last.left + ((now - last.at) / 1000) * perSecond,
    );
    const isAllowed = left >= cost;
    levels.set(key, { left: isAllowed ? left - cost : left, at: now });
    return isAllowed;
  };
}

/**
 * Runs a few pieces of work at once, and only one for each key. The others wait, and keys take turns, so that one
 * person cannot hold up everyone.
 */
export function turns(atOnce: number, mostWaiting: number) {
  const queues = new Map<string, (() => void)[]>();
  const running = new Set<string>();
  const startNext = () => {
    for (const [key, queue] of queues) {
      if (running.size >= atOnce) return;
      if (running.has(key)) continue;
      const start = queue.shift();
      queues.delete(key);
      if (queue.length > 0) queues.set(key, queue);
      if (!start) continue;
      running.add(key);
      start();
    }
  };
  return async <T>(key: string, run: () => Promise<T>): Promise<T> => {
    const queue = queues.get(key) ?? [];
    if (queue.length >= mostWaiting)
      throw new BusyError(
        "Arcanum is still working on your last requests. Try again in a moment.",
      );
    await new Promise<void>((start) => {
      queue.push(start);
      queues.set(key, queue);
      startNext();
    });
    try {
      return await run();
    } finally {
      running.delete(key);
      startNext();
    }
  };
}

/** Far more than a person needs, even when clicking quickly. */
const requests = bucket(200, 2);
/** Every change to a deck is kept, so this protects the disk. */
const changes = bucket(3000, 3000 / 86_400);
const heavyWork = turns(2, 5);

/**
 * Work for one player:
 * - "light" reads a little.
 * - "change" saves something.
 * - "heavy" compares thousands of cards, which can take a second.
 */
export type Work = "light" | "change" | "heavy";

/** Runs work for a player, unless they ask for far too much. The counts are per server process. */
export async function limited<T>(
  userId: string,
  work: readonly Work[],
  run: () => Promise<T>,
): Promise<T> {
  if (isSingleUser()) return run();
  if (!requests(userId, work.includes("heavy") ? 4 : 1))
    throw new BusyError("That was a lot at once. Wait a minute and try again.");
  if (work.includes("change") && !changes(userId, 1))
    throw new BusyError(
      "You have made thousands of changes today. Try again in an hour.",
    );
  return work.includes("heavy") ? heavyWork(userId, run) : run();
}
