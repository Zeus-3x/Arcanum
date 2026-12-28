import { getDb } from "../../../src/db.ts";
import {
  commanderQuery,
  findCommanders,
} from "../../../src/find-commanders.ts";
import { findUserId } from "../../../src/user.ts";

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
  const { collection, owned } = wanted.data;
  const ownerId = await findUserId();
  if ((collection || owned) && !ownerId)
    return Response.json({ error: "Sign in first" }, { status: 401 });
  return Response.json(await findCommanders(getDb(), ownerId, wanted.data), {
    headers: { "cache-control": "private, no-store" },
  });
}
