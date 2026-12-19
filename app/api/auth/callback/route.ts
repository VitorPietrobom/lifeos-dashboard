import { NextResponse } from "next/server";
import { exchangeCode, idTokenClaims } from "@/lib/google";
import { allowedEmails, getSession } from "@/lib/session";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const home = new URL("/", process.env.APP_URL || url.origin);
  const fail = (reason: string) => NextResponse.redirect(new URL(`/?auth=${reason}`, home));

  const session = await getSession();
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  if (!code || !state || state !== session.oauthState) return fail("invalid");
  session.oauthState = undefined;

  let tokens;
  try {
    tokens = await exchangeCode(code, url.origin);
  } catch {
    return fail("exchange");
  }
  const claims = tokens.id_token ? idTokenClaims(tokens.id_token) : {};
  const email = claims.email?.toLowerCase();
  const allowed = allowedEmails();
  if (!email || !claims.email_verified || !allowed.includes(email)) {
    session.destroy();
    return fail("denied");
  }

  session.email = email;
  session.name = claims.name;
  if (tokens.refresh_token) session.googleRefreshToken = tokens.refresh_token;
  await session.save();
  return NextResponse.redirect(home);
}
