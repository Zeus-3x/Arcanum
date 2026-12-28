import { connectedProviders } from "@arcanum/db";
import type { Metadata } from "next";
import {
  availableProviders,
  isSingleUser,
  PROVIDER_IDS,
  PROVIDERS,
} from "../../src/auth/config.ts";
import { problemText } from "../../src/auth/problems.ts";
import { connect, signOut, signOutEverywhere } from "../../src/auth-actions.ts";
import { DeleteAccount } from "../../src/components/delete-account.tsx";
import { ProviderButtons } from "../../src/components/provider-buttons.tsx";
import { SiteBar } from "../../src/components/site-bar.tsx";
import { getDb } from "../../src/db.ts";
import { currentUserId } from "../../src/user.ts";

export const metadata: Metadata = { title: "Account" };
export const dynamic = "force-dynamic";

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ problem?: string }>;
}) {
  const userId = await currentUserId("/account");
  const { problem } = await searchParams;
  const connected = await connectedProviders(getDb(), userId);
  const used = PROVIDER_IDS.filter((id) => connected.includes(id));
  const others = availableProviders().filter((id) => !connected.includes(id));
  return (
    <>
      <SiteBar at="/account" />
      <main className="page account">
        <h1>Account</h1>
        <p className="alerts" role="alert">
          {problemText(problem)}
        </p>
        {isSingleUser() ? (
          <p>
            This copy of Arcanum has no accounts. Everyone who can open it sees
            the same decks.
          </p>
        ) : (
          <section>
            <h2>Signing in</h2>
            <p>
              You sign in with{" "}
              {used.map((id) => PROVIDERS[id].name).join(" or ")}.
              {others.length > 0 &&
                " Connect another, so that either one opens the same decks."}
            </p>
            {others.length > 0 && (
              <ProviderButtons
                providers={others}
                verb="Connect"
                action={connect}
              />
            )}
            <form className="actions">
              <button type="submit" formAction={signOut}>
                Sign out
              </button>
              <button type="submit" formAction={signOutEverywhere}>
                Sign out on all devices
              </button>
            </form>
          </section>
        )}
        <section>
          <h2>Your data</h2>
          <p>
            One file with everything we store about you: your decks, their
            history and your collection.
          </p>
          <a className="button" href="/api/account/export" download>
            Download my data
          </a>
        </section>
        {!isSingleUser() && (
          <section>
            <h2>Delete account</h2>
            <DeleteAccount />
          </section>
        )}
      </main>
    </>
  );
}
