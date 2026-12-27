import { afterEach, expect, it, vi } from "vitest";
import { currentUserId, findUserId } from "./user.ts";

afterEach(() => vi.unstubAllEnvs());

it("refuses to share one user on a production server by accident", async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("ARCANUM_SINGLE_USER", undefined);
  expect(await findUserId()).toBeUndefined();
  await expect(currentUserId()).rejects.toThrow("need accounts");
});
