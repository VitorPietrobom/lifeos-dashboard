import { connection, NextResponse } from "next/server";
import { buildDashboard, sampleMode } from "@/lib/dashboard";
import { getSession } from "@/lib/session";

export async function GET(request: Request) {
  await connection();
  const force = new URL(request.url).searchParams.has("force");
  if (sampleMode()) {
    return NextResponse.json(await buildDashboard(undefined), { headers: { "cache-control": "no-store" } });
  }
  const session = await getSession();
  if (!session.email) {
    return NextResponse.json({ error: "unauthorized", signIn: "/api/auth/login" }, { status: 401 });
  }
  const data = await buildDashboard(session.googleRefreshToken, force);
  return NextResponse.json(data, { headers: { "cache-control": "no-store" } });
}
