import { connect } from "@arcanum/db";

export const dynamic = "force-dynamic";

let db: ReturnType<typeof connect> | undefined;

export async function GET() {
  try {
    db ??= connect();
    await db.execute("select 1");
    return Response.json({ status: "ok" });
  } catch (error) {
    console.error("Health check failed", error);
    return Response.json({ status: "unavailable" }, { status: 503 });
  }
}
