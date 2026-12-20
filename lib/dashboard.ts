import "server-only";
import type { Dashboard, DayCalendar } from "./types";
import { sampleDashboard, sampleEvents } from "./sample";
import { addDays, TIME_ZONE, ymdIn } from "./time";
import { calendarDay, calendarIds, googleConfigured } from "./google";
import { notionConfigured, readHealth, readNotion } from "./notion";

/** Sample mode: explicit flag, or nothing configured at all. */
export function sampleMode() {
  if (process.env.LIFEOS_SAMPLE_DATA === "1") return true;
  return !googleConfigured() && !notionConfigured();
}

// Short in-memory cache so a refresh storm doesn't hammer Notion/Google.
const TTL_MS = 30_000;
let cache: { key: string; at: number; data: Dashboard } | null = null;

export async function buildDashboard(refreshToken: string | undefined, force = false): Promise<Dashboard> {
  const now = new Date();
  if (sampleMode()) return sampleDashboard(now);

  const key = refreshToken ?? "";
  if (!force && cache && cache.key === key && now.getTime() - cache.at < TTL_MS) return cache.data;

  const today = ymdIn(now);
  const errors: string[] = [];

  const tomorrow = addDays(today, 1);
  const [notion, cal, calTomorrow, health] = await Promise.all([
    notionConfigured()
      ? readNotion(now).catch((e: Error) => (errors.push(`Notion: ${e.message}`), null))
      : (errors.push("Notion: NOTION_TOKEN not set"), null),
    refreshToken && googleConfigured()
      ? calendarDay(refreshToken, today).catch((e: Error) => (errors.push(`Calendar: ${e.message}`), null))
      : null,
    refreshToken && googleConfigured() ? calendarDay(refreshToken, tomorrow).catch(() => null) : null,
    notionConfigured()
      ? readHealth(now).catch((e: Error) => (errors.push(`Health: ${e.message}`), undefined))
      : undefined,
  ]);

  const open = notion?.tasks ?? [];
  const overdue = open.filter((t) => t.overdue).length;
  const openToday = open.filter((t) => !t.overdue && (t.due?.slice(0, 10) === today || t.status === "Doing")).length;

  const data: Dashboard = {
    syncedAt: now.toISOString(),
    status: notion || cal ? "synced" : "error",
    source: "live",
    timeZone: TIME_ZONE,
    headline: notion?.headline,
    doNext: notion?.doNext ?? [],
    tomorrow: calTomorrow?.events ?? [],
    today: { done: notion?.doneToday ?? 0, open: openToday, overdue, focus: open.slice(0, 3) },
    tasks: open,
    events: cal?.events ?? [],
    projects: notion?.projects ?? [],
    projectCounts: notion?.projectCounts ?? { active: 0, paused: 0 },
    areas: notion?.areas ?? [],
    activity: notion?.activity ?? [],
    health,
    errors: errors.length ? errors : undefined,
  };
  cache = { key, at: now.getTime(), data };
  return data;
}

export async function buildDay(refreshToken: string | undefined, which: "today" | "tomorrow"): Promise<DayCalendar> {
  const ymd = which === "today" ? ymdIn(new Date()) : addDays(ymdIn(new Date()), 1);
  if (sampleMode() || !refreshToken || !googleConfigured()) {
    return { day: ymd, events: sampleMode() ? sampleEvents(ymd, which) : [], calendars: sampleMode() ? ["Personal", "Work"] : [] };
  }
  const { events, calendars } = await calendarDay(refreshToken, ymd);
  return { day: ymd, events, calendars: calendars.length ? calendars : calendarIds() };
}
