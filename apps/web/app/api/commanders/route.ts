import { forUser } from "../../../src/deck-api.ts";
import {
  commanderQuery,
  findCommanders,
} from "../../../src/find-commanders.ts";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const wanted = commanderQuery.safeParse({
    ...Object.fromEntries(searchParams),
    card: searchParams.getAll("card"),
  });
  if (!wanted.success)
    return Response.json(
      {
        error:
          "Use card=<id>, theme=<theme>, identity=<WUBRG>, collection=true and owned=true",
      },
      { status: 400 },
    );
  return forUser("heavy", async (db, userId) =>
    Response.json(await findCommanders(db, userId, wanted.data), {
      headers: { "cache-control": "private, no-store" },
    }),
  );
}
