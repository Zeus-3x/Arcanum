import Link from "next/link";
import { availableProviders } from "../auth/config.ts";
import { problemText } from "../auth/problems.ts";
import { signIn } from "../auth-actions.ts";
import { getDb } from "../db.ts";
import { welcomeCards } from "../welcome-cards.ts";
import { CardImage } from "./card-image.tsx";
import { ProviderButtons } from "./provider-buttons.tsx";

/** What someone who is not signed in sees. */
export async function Welcome({
  next,
  problem,
}: {
  next: string;
  problem?: string;
}) {
  const providers = availableProviders();
  const cards = await welcomeCards(getDb());
  return (
    <>
      <header className="bar site">
        <b>Arcanum</b>
      </header>
      <main className="page welcome">
        <div className="intro">
          <div className="sign-in">
            <h1>Build Commander decks you understand</h1>
            <p>
              Pick a commander, or find one for the cards you love. Arcanum
              helps you choose the rest, and says why each card is there. It is
              free.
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
              Your first time here makes an account. We keep only an ID number
              from Google or Discord, not your name, email address or picture.
              One cookie keeps you signed in.{" "}
              <Link href="/privacy">Privacy policy</Link>
            </p>
          </div>
          {cards && (
            <div className="fan" aria-hidden="true">
              {cards.hero.map((card) => (
                <CardImage key={card.oracleId} card={card} size="normal" />
              ))}
            </div>
          )}
        </div>
        {cards && (
          <section className="example" aria-labelledby="example">
            <h2 id="example">Every card comes with a reason</h2>
            <p>
              Asked for a token deck around {cards.leader.name} for $100,
              Arcanum picked these, among others:
            </p>
            <ul>
              {cards.picks.map(({ card, why }) => (
                <li key={card.oracleId}>
                  <CardImage card={card} />
                  <div>
                    <h3>{card.name}</h3>
                    <p>{why}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
        <ul className="promises">
          <li>
            <b>Lock what you love.</b> Arcanum builds around the cards you want
            to keep.
          </li>
          <li>
            <b>Use what you own.</b> Import your collection and see what is
            missing.
          </li>
          <li>
            <b>Set a budget and bracket.</b> Arcanum keeps to both when it
            builds.
          </li>
        </ul>
      </main>
    </>
  );
}
