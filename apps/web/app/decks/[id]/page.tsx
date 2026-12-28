import { DeckNotFoundError, loadDeck } from "@arcanum/db";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Editor } from "../../../src/components/editor.tsx";
import { getDb } from "../../../src/db.ts";
import { deckView } from "../../../src/deck-view.ts";
import { currentUserId } from "../../../src/user.ts";

export const metadata: Metadata = { title: "Deck" };

export default async function DeckPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const ownerId = await currentUserId(`/decks/${id}`);
  const deck = await loadDeck(getDb(), ownerId, id).catch((error) => {
    if (error instanceof DeckNotFoundError) notFound();
    throw error;
  });
  return <Editor initial={await deckView(getDb(), ownerId, deck)} />;
}
