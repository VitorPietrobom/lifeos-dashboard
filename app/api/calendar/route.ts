import { connection, NextResponse } from "next/server";
import { buildDay, sampleMode } from "@/lib/dashboard";
import { getSession } from "@/lib/session";

// GET /api/calendar?day=today|tomorrow
export async function GET(request: Request) {
  await connection();
  const which = new URL(request.url).searchParams.get("day") === "tomorrow" ? "tomorrow" : "today";
  if (sampleMode()) return NextResponse.json(await buildDay(undefined, which));
  const session = await getSession();
  if (!session.email) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await buildDay(session.googleRefreshToken, which), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
