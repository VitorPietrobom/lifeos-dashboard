import "server-only";
import { cookies } from "next/headers";
import { getIronSession, type SessionOptions } from "iron-session";

export type SessionData = {
  email?: string;
  name?: string;
  googleRefreshToken?: string;
  oauthState?: string;
};

function options(): SessionOptions {
  const password = process.env.SESSION_SECRET;
  if (!password || password.length < 32) {
    throw new Error("SESSION_SECRET must be set to at least 32 characters");
  }
  return {
    cookieName: "lifeos_session",
    password,
    ttl: 60 * 60 * 24 * 90, // 90 days: the dashboard stays signed in on its screen
    cookieOptions: { secure: process.env.NODE_ENV === "production", sameSite: "lax", httpOnly: true },
  };
}

export async function getSession() {
  return getIronSession<SessionData>(await cookies(), options());
}

export function allowedEmails(): string[] {
  return (process.env.ALLOWED_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}
