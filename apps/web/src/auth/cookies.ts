import { cookies } from "next/headers";
import { z } from "zod";
import { PROVIDER_IDS, siteUrl } from "./config.ts";

const DAY = 86_400;
/** Browsers only accept `__Host-` cookies over HTTPS, from this exact site. */
const isSecure = () => siteUrl().protocol === "https:";
const sessionName = () => (isSecure() ? "__Host-session" : "session");
const flowName = () => (isSecure() ? "__Host-sign-in" : "sign-in");
const options = () =>
  ({
    httpOnly: true,
    secure: isSecure(),
    // Not "strict", as the browser comes back from another site.
    sameSite: "lax",
    path: "/",
  }) as const;

export const sessionToken = async (): Promise<string | undefined> =>
  (await cookies()).get(sessionName())?.value;
/** The browser keeps it as long as it can. The database decides when it ends. */
export const setSessionToken = async (token: string) =>
  (await cookies()).set(sessionName(), token, {
    ...options(),
    maxAge: 400 * DAY,
  });
export const clearSessionToken = async () =>
  (await cookies()).set(sessionName(), "", { ...options(), maxAge: 0 });

const flow = z.object({
  provider: z.enum(PROVIDER_IDS),
  state: z.string(),
  nonce: z.string(),
  verifier: z.string(),
  /** The page to show afterwards. */
  next: z.string(),
  /** Set to add an account to this user, instead of signing in. */
  connectTo: z.uuid().optional(),
});
/** A sign-in that is under way in this browser. */
export type SignInFlow = z.infer<typeof flow>;

export const saveFlow = async (value: SignInFlow) =>
  (await cookies()).set(flowName(), JSON.stringify(value), {
    ...options(),
    maxAge: 600,
  });
/** Each sign-in can finish once. */
export async function takeFlow(): Promise<SignInFlow | undefined> {
  const store = await cookies();
  const value = store.get(flowName())?.value;
  store.set(flowName(), "", { ...options(), maxAge: 0 });
  if (!value) return undefined;
  try {
    return flow.parse(JSON.parse(value));
  } catch {
    return undefined;
  }
}
