import { z } from "zod";
import { deckJson } from "../../../../../src/deck-api.ts";
import { findGuide } from "../../../../../src/find-swaps.ts";

const stepName = z.string().min(1).max(100);
const query = z.object({
  step: stepName.optional(),
  skip: z.array(stepName).max(50),
});

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { searchParams } = new URL(request.url);
  const wanted = query.safeParse({
    step: searchParams.get("step") ?? undefined,
    skip: searchParams.getAll("skip"),
  });
  if (!wanted.success)
    return Response.json(
      { error: "Use step=<step> and skip=<step>" },
      { status: 400 },
    );
  return deckJson(params, (db, ownerId, deckId) =>
    findGuide(db, ownerId, deckId, wanted.data),
  );
}
