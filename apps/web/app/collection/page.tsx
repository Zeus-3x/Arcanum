import { collectionSummary } from "@arcanum/db";
import type { Metadata } from "next";
import { CardBrowser } from "../../src/components/card-browser.tsx";
import { CollectionImport } from "../../src/components/collection-import.tsx";
import { SiteBar } from "../../src/components/site-bar.tsx";
import { getDb } from "../../src/db.ts";
import { currentUserId } from "../../src/user.ts";

export const metadata: Metadata = { title: "Collection" };
export const dynamic = "force-dynamic";

export default async function CollectionPage() {
  const { copies, proxies, differentCards, missingFromCatalog, imports } =
    await collectionSummary(getDb(), await currentUserId("/collection"));
  const number = (value: number) => value.toLocaleString("en");
  return (
    <>
      <SiteBar at="/collection" />
      <main className="page collection">
        <h1>Your collection</h1>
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
        <CollectionImport hasCollection={differentCards > 0}>
          {imports.length > 0 && (
            <details className="past">
              <summary>Past imports</summary>
              <ul>
                {imports.map(
                  ({ id, fileName, replaced, copies: imported, createdAt }) => (
                    <li key={id}>
                      {createdAt.toLocaleDateString("en", {
                        dateStyle: "medium",
                      })}
                      : {replaced ? "replaced with" : "added"}{" "}
                      {number(imported)} cards from {fileName}
                    </li>
                  ),
                )}
              </ul>
            </details>
          )}
        </CollectionImport>
        {differentCards > 0 && (
          <CardBrowser
            key={imports[0]?.id}
            title="Your cards"
            only="owned"
            hasCollection
          />
        )}
      </main>
    </>
  );
}
