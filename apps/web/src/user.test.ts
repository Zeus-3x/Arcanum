import { afterEach, expect, it, vi } from "vitest";
import { currentUserId } from "./user.ts";

afterEach(() => vi.unstubAllEnvs());

it("refuses to share one user on a production server by accident", async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("ARCANUM_SINGLE_USER", undefined);
  await expect(currentUserId()).rejects.toThrow("Decks need accounts");
});
