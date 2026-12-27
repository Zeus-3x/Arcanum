import { collectionSummary } from "@arcanum/db";
import Link from "next/link";
import { CollectionImport } from "../../src/components/collection-import.tsx";
import { getDb } from "../../src/db.ts";
import { currentUserId } from "../../src/user.ts";

export const dynamic = "force-dynamic";

export default async function CollectionPage() {
  const { copies, proxies, differentCards, missingFromCatalog, imports } =
    await collectionSummary(getDb(), await currentUserId());
  const number = (value: number) => value.toLocaleString("en");
  return (
    <>
      <header className="bar">
        <Link href="/">Decks</Link>
        <h1>Collection</h1>
      </header>
      <main className="collection">
        {differentCards === 0 ? (
          <p>
            Your collection is empty. Import it to see which cards you own while
            building.
          </p>
        ) : (
          <p>
            <span className="big">{number(copies)} cards</span> owned,{" "}
            {number(differentCards)} different.
            {proxies > 0 && ` Plus ${number(proxies)} proxies.`}
            {missingFromCatalog > 0 &&
              ` ${number(missingFromCatalog)} are no longer in the card catalog.`}
          </p>
        )}
        <CollectionImport hasCollection={differentCards > 0} />
        {imports.length > 0 && (
          <section>
            <h2>Past imports</h2>
            <ul>
              {imports.map(
                ({ id, fileName, replaced, copies: imported, createdAt }) => (
                  <li key={id}>
                    {createdAt.toLocaleDateString("en", {
                      dateStyle: "medium",
                    })}
                    : {replaced ? "replaced with" : "added"} {number(imported)}{" "}
                    cards from {fileName}
                  </li>
                ),
              )}
            </ul>
          </section>
        )}
      </main>
    </>
  );
}
