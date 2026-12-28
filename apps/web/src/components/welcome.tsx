import Link from "next/link";
import { availableProviders } from "../auth/config.ts";
import { problemText } from "../auth/problems.ts";
import { signIn } from "../auth-actions.ts";
import { ProviderButtons } from "./provider-buttons.tsx";

/** What someone who is not signed in sees. */
export function Welcome({ next, problem }: { next: string; problem?: string }) {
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
            next={next}
          />
        ) : (
          <p>Signing in is not set up on this server yet.</p>
        )}
        <p className="note">
          Your first time here makes an account. We keep only an ID number from
          Google or Discord, not your name, email address or picture. One cookie
          keeps you signed in. <Link href="/privacy">Privacy policy</Link>
        </p>
      </main>
    </>
  );
}
