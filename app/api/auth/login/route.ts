import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { authorizeUrl, googleConfigured } from "@/lib/google";
import { getSession } from "@/lib/session";

export async function GET(request: Request) {
  if (!googleConfigured()) {
    return NextResponse.json({ error: "Google sign-in is not configured (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)" }, { status: 500 });
  }
  const session = await getSession();
  const state = randomBytes(16).toString("hex");
  session.oauthState = state;
  await session.save();
  return NextResponse.redirect(authorizeUrl(new URL(request.url).origin, state));
}
