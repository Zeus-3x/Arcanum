import { expect, it, vi } from "vitest";
import { remember } from "./candidates.ts";
import { BusyError, bucket, turns } from "./limits.ts";

it("allows a burst and then a steady rate for each person", () => {
  const allow = bucket(3, 1);
  const now = 1_000_000;
  const burst = [1, 2, 3, 4].map(() => allow("ann", 1, now));
  expect(burst).toEqual([true, true, true, false]);
  expect(allow("bob", 3, now)).toBe(true);
  expect(allow("ann", 1, now + 1000)).toBe(true);
  expect(allow("ann", 1, now + 1000)).toBe(false);
  // Being refused costs nothing, and waiting long saves up no more than a burst.
  expect(allow("ann", 3, now + 60_000)).toBe(true);
  expect(allow("ann", 1, now + 60_000)).toBe(false);
});

it("runs one thing at a time for each person, and lets people take turns", async () => {
  const run = turns(2, 5);
  const started: string[] = [];
  const finish = new Map<string, () => void>();
  const work = (key: string, name: string) =>
    run(key, () => {
      started.push(name);
      return new Promise<void>((done) => finish.set(name, done));
    });
  const all = [
    work("ann", "ann 1"),
    work("ann", "ann 2"),
    work("ann", "ann 3"),
    work("bob", "bob 1"),
    work("cat", "cat 1"),
  ];
  const settle = () => new Promise((done) => setTimeout(done));
  await settle();
  expect(started).toEqual(["ann 1", "bob 1"]);
  finish.get("ann 1")?.();
  await settle();
  expect(started).toHaveLength(3);
  finish.get("bob 1")?.();
  await settle();
  expect(started.slice(2).sort()).toEqual(["ann 2", "cat 1"]);
  finish.get("ann 2")?.();
  finish.get("cat 1")?.();
  await settle();
  expect(started.at(-1)).toBe("ann 3");
  finish.get("ann 3")?.();
  await Promise.all(all);
});

it("refuses to line up too much, and goes on after a failure", async () => {
  const run = turns(1, 1);
  const fails = run("ann", () => Promise.reject(new Error("broken")));
  const next = run("ann", async () => "next");
  await expect(run("ann", async () => "")).rejects.toThrow(BusyError);
  await expect(fails).rejects.toThrow("broken");
  expect(await next).toBe("next");
});

it("shares one answer until it is old or outdated, and forgets failures", async () => {
  vi.useFakeTimers();
  let version = 1;
  const load = vi.fn(async () => ({}));
  const get = remember(load, async () => version, 1000);
  const key = {};
  const [a, b] = await Promise.all([get(key), get(key)]);
  expect(b).toBe(a);
  version = 2;
  expect(await get(key)).not.toBe(a);
  vi.advanceTimersByTime(1001);
  await get(key);
  expect(load).toHaveBeenCalledTimes(3);
  load.mockRejectedValueOnce(new Error("down"));
  version = 3;
  await expect(get(key)).rejects.toThrow("down");
  await get(key);
  expect(load).toHaveBeenCalledTimes(5);
  vi.useRealTimers();
});
