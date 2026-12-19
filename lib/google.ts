import "server-only";
import type { CalendarEvent } from "./types";
import { dayBounds } from "./time";

// Google sign-in (OpenID Connect) + read-only Google Calendar, server side only.

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_SCOPES = ["openid", "email", "profile", "https://www.googleapis.com/auth/calendar.readonly"];

export function googleConfigured() {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function redirectUri(origin: string) {
  return `${process.env.APP_URL || origin}/api/auth/callback`;
}

export function authorizeUrl(origin: string, state: string) {
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(origin),
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `${AUTH_URL}?${p}`;
}

type TokenResponse = { access_token: string; expires_in: number; refresh_token?: string; id_token?: string };

export async function exchangeCode(code: string, origin: string): Promise<TokenResponse> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: redirectUri(origin),
      grant_type: "authorization_code",
    }),
  });
  if (!res.ok) throw new Error(`Google token exchange failed (${res.status})`);
  return res.json();
}

/** Reads claims from an ID token received directly from Google's token endpoint over TLS. */
export function idTokenClaims(idToken: string): { email?: string; email_verified?: boolean; name?: string } {
  const payload = idToken.split(".")[1];
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
}

const accessCache = new Map<string, { token: string; exp: number }>();

async function accessToken(refreshToken: string): Promise<string> {
  const hit = accessCache.get(refreshToken);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) throw new Error(`Google token refresh failed (${res.status})`);
  const json = (await res.json()) as TokenResponse;
  accessCache.set(refreshToken, { token: json.access_token, exp: Date.now() + json.expires_in * 1000 });
  return json.access_token;
}

export function calendarIds(): string[] {
  return (process.env.GOOGLE_CALENDAR_IDS || "primary").split(",").map((s) => s.trim()).filter(Boolean);
}

type GEvent = {
  id: string;
  status?: string;
  summary?: string;
  location?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  extendedProperties?: { private?: Record<string, string>; shared?: Record<string, string> };
};

/** Events overlapping the local day `ymd`, across the configured calendars. */
export async function calendarDay(refreshToken: string, ymd: string): Promise<{ events: CalendarEvent[]; calendars: string[] }> {
  const token = await accessToken(refreshToken);
  const { start, end } = dayBounds(ymd);
  const ids = calendarIds();
  const names: string[] = [];
  const lists = await Promise.all(
    ids.map(async (cal) => {
      const p = new URLSearchParams({ timeMin: start, timeMax: end, singleEvents: "true", orderBy: "startTime", maxResults: "50" });
      const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal)}/events?${p}`, {
        headers: { authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`Google Calendar ${cal} failed (${res.status})`);
      const json = (await res.json()) as { summary?: string; items?: GEvent[] };
      const calName = cal === "primary" ? "Personal" : json.summary || cal;
      names.push(calName);
      return (json.items || [])
        .filter((e) => e.status !== "cancelled")
        .map<CalendarEvent>((e) => {
          const allDay = !e.start?.dateTime;
          const props = { ...e.extendedProperties?.shared, ...e.extendedProperties?.private };
          return {
            id: e.id,
            title: e.summary || "Busy",
            start: e.start?.dateTime || e.start?.date || start,
            end: e.end?.dateTime || e.end?.date || end,
            allDay,
            location: e.location,
            calendar: calName,
            // Agents can tag events they create/move with extendedProperties.private.lifeosChangedBy.
            changedBy: props.lifeosChangedBy,
          };
        });
    }),
  );
  const events = lists.flat().sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  return { events, calendars: names };
}
