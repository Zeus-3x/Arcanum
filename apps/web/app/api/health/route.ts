import { getDb } from "../../../src/db.ts";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await getDb().execute("select 1");
    return Response.json({ status: "ok" });
  } catch (error) {
    console.error("Health check failed", error);
    return Response.json({ status: "unavailable" }, { status: 503 });
  }
}
