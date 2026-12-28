import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { availableProviders, safePath } from "../../src/auth/config.ts";
import { problemText } from "../../src/auth/problems.ts";
import { signIn } from "../../src/auth-actions.ts";
import { ProviderButtons } from "../../src/components/provider-buttons.tsx";
import { findUserId } from "../../src/user.ts";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; problem?: string }>;
}) {
  const { next, problem } = await searchParams;
  const after = safePath(typeof next === "string" ? next : undefined);
  if (await findUserId()) redirect(after);
  const providers = availableProviders();
  return (
    <>
      <header className="bar site">
        <b>Arcanum</b>
      </header>
      <main className="page sign-in">
        <h1>Build Commander decks you understand</h1>
        <p>
          Pick a commander, or find one for the cards you love. Arcanum helps
          you choose the rest, and says why each card is there. It is free.
        </p>
        <p className="alerts" role="alert">
          {problemText(problem)}
        </p>
        {providers.length > 0 ? (
          <ProviderButtons
            providers={providers}
            verb="Continue with"
            action={signIn}
            next={after}
          />
        ) : (
          <p>Signing in is not set up on this server yet.</p>
        )}
        <p className="note">
          Your first time here makes an account. We keep only an ID number from
          Google or Discord, not your name, email address or picture. One cookie
          keeps you signed in.
        </p>
      </main>
    </>
  );
}
