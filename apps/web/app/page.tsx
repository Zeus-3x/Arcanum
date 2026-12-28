import { catalogDate, deckSummaries, newestPrintings } from "@arcanum/db";
import Link from "next/link";
import { cardView } from "../src/card-view.ts";
import { DeckTile } from "../src/components/deck-tile.tsx";
import { SiteBar } from "../src/components/site-bar.tsx";
import { Welcome } from "../src/components/welcome.tsx";
import { getDb } from "../src/db.ts";
import { findUserId } from "../src/user.ts";

export const dynamic = "force-dynamic";

export default async function Home() {
  const userId = await findUserId();
  if (!userId) return <Welcome next="/" />;
  const [decks, cardData] = await Promise.all([
    deckSummaries(getDb(), userId),
    catalogDate(getDb()),
  ]);
  const leaders = decks.flatMap((deck) => deck.commanders.slice(0, 1));
  const printings = await newestPrintings(getDb(), leaders);
  const daysOld = cardData ? (Date.now() - cardData.getTime()) / 86_400_000 : 0;
  return (
    <>
      <SiteBar at="/" />
      <main className="page">
        <h1>{decks.length > 0 ? "Your decks" : "Build your first deck"}</h1>
        {decks.length > 0 ? (
          <ul className="shelf">
            {decks.map((deck) => {
              const [leader] = deck.commanders;
              return (
                <DeckTile
                  key={deck.id}
                  deck={deck}
                  leader={
                    leader &&
                    cardView(
                      leader,
                      deck.printings.get(leader.oracleId) ??
                        printings.get(leader.oracleId),
                    )
                  }
                />
              );
            })}
          </ul>
        ) : (
          <div className="ways">
            <Link href="/new">
              <strong>Pick a commander</strong>
              Then choose cards one step at a time, or let Arcanum fill the
              deck.
            </Link>
            <Link href="/new?from=list">
              <strong>Bring a decklist</strong>
              Paste a list you already have and see what to improve.
            </Link>
          </div>
        )}
        <p className="note">
          {cardData
            ? `Card data from ${cardData.toLocaleDateString("en", { dateStyle: "medium" })}.`
            : "No card data yet. Run “npm run catalog -- import”."}
          {daysOld > 3 &&
            " It should update daily, so check that “npm run worker” is running."}
        </p>
      </main>
    </>
  );
}
