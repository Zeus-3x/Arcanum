import { catalogDate, listDecks } from "@arcanum/db";
import Link from "next/link";
import { NewDeckForm } from "../src/components/new-deck-form.tsx";
import { getDb } from "../src/db.ts";
import { currentUserId } from "../src/user.ts";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [decks, cardData] = await Promise.all([
    listDecks(getDb(), await currentUserId()),
    catalogDate(getDb()),
  ]);
  const daysOld = cardData ? (Date.now() - cardData.getTime()) / 86_400_000 : 0;
  return (
    <>
      <header className="bar">
        <h1>Arcanum</h1>
        <Link href="/collection">Collection</Link>
      </header>
      <main className="home">
        <section>
          <h2>Your decks</h2>
          {decks.length === 0 && (
            <p className="note">No decks yet. Create one to start.</p>
          )}
          <ul className="deck-links">
            {decks.map((deck) => (
              <li key={deck.id}>
                <Link href={`/decks/${deck.id}`}>{deck.name}</Link>
                <small>
                  Changed{" "}
                  {deck.updatedAt.toLocaleDateString("en", {
                    dateStyle: "medium",
                  })}
                </small>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2>New deck</h2>
          <NewDeckForm />
        </section>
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
