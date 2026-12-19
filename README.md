# LifeOS Dashboard

A calm, view-only screen on top of Life OS (Notion) and Google Calendar.
Built from the Claude Design concept: white paper, near-black ink, 1px hairlines,
orange only for overdue / now. Designed for a vertical 1080×1920 monitor first,
with an e-ink panel as the final target. No animations, refresh every 60 s.

Agents (Claude, Claude Code, ChatGPT, Muse) change Life OS all day; the dashboard only shows.

## Stack

- Next.js 16 (App Router) + TypeScript, deployed on Vercel
- LifeOS API as server routes: `GET /api/dashboard`, `GET /api/calendar?day=today|tomorrow`
- Google sign-in (OAuth / OpenID Connect) restricted to `ALLOWED_EMAILS`; the same consent grants read-only Google Calendar
- Notion read through an internal integration token on the server
- Session in an encrypted, httpOnly cookie (iron-session). No Notion or Google tokens in the browser.

## Run

```bash
npm install
npm run dev
```

With no env vars set it runs in **sample-data mode** (no login), matching the design canvas.
Copy `.env.example` to `.env.local` to connect real data.

## Connect real data

1. **Session**: set `SESSION_SECRET` (32+ chars) and `ALLOWED_EMAILS`.
2. **Google**: in Google Cloud Console create an OAuth client (Web application), enable the Google Calendar API,
   add the redirect URI `https://<your-domain>/api/auth/callback` (and `http://localhost:3000/api/auth/callback`).
   Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, optionally `GOOGLE_CALENDAR_IDS`.
3. **Notion**: create an internal integration with read-only content access, share the Tasks, Projects and Areas
   databases with it, and set `NOTION_TOKEN`.

Once any integration is configured, the dashboard requires Google sign-in.

## Data contract

`GET /api/dashboard` → `{ syncedAt, status, source, timeZone, today: { done, open, overdue, focus }, tasks, events, projects, projectCounts, areas, activity }`.
See `lib/types.ts`.

Agents can mark calendar events they created or moved by setting
`extendedProperties.private.lifeosChangedBy` (e.g. `"Claude"`); the day view shows it as provenance.
