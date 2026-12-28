import { ownsAnything } from "@arcanum/db";
import type { Metadata } from "next";
import { NewDeck } from "../../src/components/new-deck.tsx";
import { SiteBar } from "../../src/components/site-bar.tsx";
import { getDb } from "../../src/db.ts";
import { currentUserId } from "../../src/user.ts";

export const metadata: Metadata = { title: "New deck" };

export default async function NewDeckPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  const { from } = await searchParams;
  return (
    <>
      <SiteBar at="/new" />
      <main className="page">
        <h1>New deck</h1>
        <NewDeck
          from={from === "list" || from === "help" ? from : "pick"}
          hasCollection={
            await ownsAnything(getDb(), await currentUserId("/new"))
          }
        />
      </main>
    </>
  );
}
