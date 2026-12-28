import {
  connectIdentity,
  createSession,
  endSession,
  userFor,
} from "@arcanum/db";
import { safePath, siteUrl } from "../../../../../src/auth/config.ts";
import {
  sessionToken,
  setSessionToken,
  takeFlow,
} from "../../../../../src/auth/cookies.ts";
import { finishSignIn } from "../../../../../src/auth/providers.ts";
import { getDb } from "../../../../../src/db.ts";
import { findUserId } from "../../../../../src/user.ts";

/** Google and Discord send the browser here after someone signs in with them. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ provider: string }> },
) {
  const go = (path: string) =>
    new Response(null, {
      status: 303,
      headers: {
        location: new URL(path, siteUrl()).href,
        "cache-control": "no-store",
      },
    });
  const flow = await takeFlow();
  // Someone reloaded the page, waited too long, or followed a link that was not theirs.
  if (!flow || flow.provider !== (await params).provider)
    return go("/sign-in?problem=expired");
  const page = flow.connectTo ? "/account" : "/sign-in";
  const { searchParams, search } = new URL(request.url);
  if (searchParams.get("error") === "access_denied")
    return go(`${page}?problem=cancelled`);

  const { provider } = flow;
  let subject: string;
  try {
    subject = await finishSignIn(provider, search, flow);
  } catch (error) {
    console.error(`Sign-in with ${provider} failed`, error);
    return go(`${page}?problem=failed`);
  }
  const db = getDb();
  if (flow.connectTo) {
    // Someone else may have signed in since.
    if ((await findUserId()) !== flow.connectTo)
      return go("/sign-in?problem=expired");
    const result = await connectIdentity(db, flow.connectTo, {
      provider,
      subject,
    });
    return go(result === "taken" ? "/account?problem=taken" : "/account");
  }
  const userId = await userFor(
    db,
    { provider, subject },
    { keepLocalUser: process.env.NODE_ENV === "development" },
  );
  const old = await sessionToken();
  if (old) await endSession(db, old);
  await setSessionToken(await createSession(db, userId));
  return go(safePath(flow.next));
}
