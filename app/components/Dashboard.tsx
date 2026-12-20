"use client";

import { useCallback, useEffect, useState } from "react";
import { Icon, type IconName } from "./icons";
import type { CalendarEvent, Dashboard as Data, Health as HealthData, HealthValue, NextItem, Project } from "@/lib/types";

// Option C2, "daily brief": date, one headline, three things to do next,
// today's calendar with a NOW line, tomorrow in one row, projects in motion.
// View-only, no animation, grayscale-safe (orange only marks lateness and NOW).

const REFRESH_MS = 60_000;
const STALE_MS = 5 * 60_000;
const POMODORO_MIN = 25;
const MAX_TODAY = 5;

// ---------- time helpers (always in the dashboard's zone) ----------
function parts(d: Date, tz: string) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "00";
  return { ymd: `${g("year")}-${g("month")}-${g("day")}`, hm: `${g("hour")}:${g("minute")}` };
}
const hhmm = (iso: string, tz: string) => parts(new Date(iso), tz).hm;

function longDate(d: Date, tz: string) {
  const f = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-GB", { timeZone: tz, ...o });
  return `${f({ weekday: "long" })}, ${f({ day: "numeric" })} ${f({ month: "long" })}`;
}

/** Whole days between two YYYY-MM-DD dates. */
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000);

function lateness(item: NextItem, today: string): { text: string; late: boolean } | null {
  if (!item.due) return null;
  const days = dayDiff(today, item.due.slice(0, 10));
  if (item.overdue && days > 0) return { text: `${days} d late`, late: true };
  if (days === 0) return { text: "today", late: false };
  return null;
}

function duration(pomodoros: number) {
  const mins = pomodoros * POMODORO_MIN;
  const h = Math.floor(mins / 60), m = mins % 60;
  if (!h) return `about ${m} min`;
  return m ? `about ${h} h ${String(m).padStart(2, "0")}` : `about ${h} h`;
}
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// ---------- data ----------
type LoadState =
  | { kind: "loading" }
  | { kind: "signin"; reason?: string }
  | { kind: "ready"; data: Data; failed: boolean };

export default function Dashboard() {
  const [now, setNow] = useState<Date | null>(null);
  const [state, setState] = useState<LoadState>({ kind: "loading" });

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard", { cache: "no-store" });
      if (res.status === 401) {
        const reason = new URLSearchParams(window.location.search).get("auth") ?? undefined;
        setState({ kind: "signin", reason });
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      setState({ kind: "ready", data: (await res.json()) as Data, failed: false });
    } catch {
      setState((s) => (s.kind === "ready" ? { ...s, failed: true } : { kind: "signin", reason: "error" }));
    } finally {
      setNow(new Date());
    }
  }, []);

  // Data every 60 s; the clock ticks on the minute boundary.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    const data = setInterval(load, REFRESH_MS);
    let clock: ReturnType<typeof setInterval> | undefined;
    const align = setTimeout(() => {
      setNow(new Date());
      clock = setInterval(() => setNow(new Date()), 60_000);
    }, 60_000 - (Date.now() % 60_000));
    return () => { clearInterval(data); clearTimeout(align); if (clock) clearInterval(clock); };
  }, [load]);

  if (state.kind === "loading" || !now) return <main className="brief" aria-busy="true" />;
  if (state.kind === "signin") return <SignIn reason={state.reason} />;

  const { data, failed } = state;
  const tz = data.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = parts(now, tz).ymd;
  const stale = failed || data.status === "error" || now.getTime() - Date.parse(data.syncedAt) > STALE_MS;

  return (
    <main className="brief">
      <div className="col col-a">
        <header className="b-header">
          <div className="b-date">{longDate(now, tz)}</div>
          <div className="b-time">
            {parts(now, tz).hm}
            {stale && <span className="b-stale">Last synced {hhmm(data.syncedAt, tz)}</span>}
            {!stale && data.source === "sample" && <span className="b-stale">Sample data</span>}
          </div>
        </header>

        {data.headline && <h1 className="b-headline">{data.headline}</h1>}

        <DoNext items={data.doNext ?? []} today={today} />
      </div>

      <div className="col col-b">
        <Today events={data.events} now={now} tz={tz} />
        <Tomorrow events={data.tomorrow ?? []} tz={tz} />
        <Projects projects={data.projects.slice(0, data.health ? 3 : 4)} />
        {data.health && <Health health={data.health} today={today} />}
      </div>
    </main>
  );
}

// ---------- sections ----------
function DoNext({ items, today }: { items: NextItem[]; today: string }) {
  const total = items.reduce((n, t) => n + (t.pomodoros ?? 0), 0);
  return (
    <section aria-label="Do next" className="b-next">
      <div className="b-label-row">
        <h2 className="b-label"><Icon name="check" />Do next</h2>
        {total > 0 && <span className="b-label-aside">{plural(total, "pomodoro")} · {duration(total)}</span>}
      </div>
      {items.length === 0 && <p className="b-empty">Nothing to do next.</p>}
      {items.map((t) => {
        const late = lateness(t, today);
        return (
          <div key={t.id} className="b-task">
            <div className="b-task-main">
              <span className="b-task-title">{t.title}</span>
              <span className="b-task-meta">
                <span className="b-meta-text">
                  {t.private && <Icon name="lock" />}
                  {t.meta}
                </span>
                {late && (
                  <span className={`b-due${late.late ? " b-late" : ""}`}>
                    <Icon name="clock" />
                    {late.text}
                  </span>
                )}
              </span>
            </div>
            {!!t.pomodoros && (
              <div className="b-pomo">
                <span aria-hidden="true" className="b-squares">
                  {Array.from({ length: Math.min(t.pomodoros, 8) }, (_, i) => <span key={i} />)}
                </span>
                <span className="b-pomo-n">{plural(t.pomodoros, "pomodoro")}</span>
              </div>
            )}
          </div>
        );
      })}
      {items.length > 0 && <div className="b-rule" />}
    </section>
  );
}

function Today({ events, now, tz }: { events: CalendarEvent[]; now: Date; tz: string }) {
  const t = now.getTime();
  const allDay = events.filter((e) => e.allDay);
  const timed = events.filter((e) => !e.allDay);
  // NOW sits before the first event that hasn't ended. When the day is full,
  // drop the oldest past events first, keeping one past event above the line.
  const firstLive = timed.findIndex((e) => Date.parse(e.end) > t);
  const nowAt = firstLive === -1 ? timed.length : firstLive;
  const room = Math.max(0, MAX_TODAY - allDay.length);
  const from = Math.max(0, Math.min(nowAt - 1, timed.length - room));
  const shown = timed.slice(from, from + room);
  const hidden = timed.length - shown.length;
  const nowIdx = nowAt - from;

  const row = (e: CalendarEvent, past: boolean) => (
    <div key={e.id} className={`b-event${past ? " is-past" : ""}`}>
      <span className="b-event-time">{e.allDay ? <Icon name="calendar" className="b-allday" /> : hhmm(e.start, tz)}</span>
      <span className="b-event-title">{e.title}</span>
      {e.location && (
        <span className="b-event-place">
          <Icon name="pin" />
          {e.location.split(",")[0]}
        </span>
      )}
    </div>
  );

  return (
    <section aria-label="Today" className="b-today">
      <h2 className="b-label"><Icon name="sun" />Today</h2>
      {events.length === 0 ? (
        <p className="b-empty">Nothing on the calendar.</p>
      ) : (
        <div className="b-events">
          {allDay.map((e) => row(e, false))}
          {shown.map((e, i) => (
            <div key={e.id} className="b-slot">
              {i === nowIdx && <NowLine />}
              {row(e, i < nowIdx)}
            </div>
          ))}
          {nowIdx >= shown.length && timed.length > 0 && <NowLine />}
          {hidden > 0 && <p className="b-more">{plural(hidden, "more event")}</p>}
        </div>
      )}
    </section>
  );
}

function NowLine() {
  return (
    <div className="b-now" role="separator" aria-label="Now">
      <span>Now</span>
      <span aria-hidden="true" className="b-now-line" />
    </div>
  );
}

function Tomorrow({ events, tz }: { events: CalendarEvent[]; tz: string }) {
  const list = [...events.filter((e) => !e.allDay), ...events.filter((e) => e.allDay)].slice(0, 3);
  return (
    <section aria-label="Tomorrow" className="b-tomorrow">
      <h2 className="b-label"><Icon name="sunrise" />Tomorrow</h2>
      {list.length === 0 ? (
        <p className="b-empty">Nothing on the calendar.</p>
      ) : (
        <div className="b-tomorrow-row">
          {list.map((e) => (
            <div key={e.id} className="b-tm">
              <span className="b-tm-time">{e.allDay ? "All day" : hhmm(e.start, tz)}</span>
              <span className="b-tm-title">{e.title}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Projects({ projects }: { projects: Project[] }) {
  if (projects.length === 0) return null;
  return (
    <section aria-label="Projects in motion" className="b-projects">
      <h2 className="b-label"><Icon name="layers" />Projects in motion</h2>
      {projects.map((p) => (
        <div key={p.id} className="b-project">
          <span className="b-project-name">{p.name.replace(/\s*\([^)]*\)\s*$/, "")}</span>
          <span className="b-project-line">{p.line ?? p.nextAction ?? ""}</span>
        </div>
      ))}
    </section>
  );
}

const nf = (n: number, digits = 0) => n.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits });

/** "Dec 16" when a value is older than yesterday, so a stale number never reads as today's. */
function age(v: HealthValue, today: string) {
  const days = dayDiff(today, v.date);
  if (days <= 1) return null;
  return new Date(`${v.date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
}

/** Up / down / level against the 7-day average (within 5% counts as level). */
function trend(v: HealthValue): IconName | undefined {
  if (v.avg === undefined || v.avg === 0) return undefined;
  const r = v.value / v.avg;
  return r > 1.05 ? "up" : r < 0.95 ? "down" : "flat";
}

function Health({ health, today }: { health: HealthData; today: string }) {
  const { sleep, steps, exercise, restingHr, hrv } = health;
  const cells: { key: string; icon: IconName; value: string; unit?: string; label: string; trend?: IconName; sub: (string | null | false | undefined)[] }[] = [];
  if (sleep) cells.push({
    key: "sleep", icon: "moon", trend: trend(sleep), value: nf(sleep.value, 1), unit: "h", label: "Sleep",
    sub: [sleep.avg !== undefined && `avg ${nf(sleep.avg, 1)} h`, age(sleep, today)],
  });
  if (steps || exercise) {
    const lead = steps ?? exercise!;
    cells.push({
      key: "steps", icon: "steps", trend: steps && !steps.partial ? trend(steps) : undefined, value: steps ? nf(steps.value) : nf(exercise!.value), unit: steps ? undefined : "min",
      label: steps ? (steps.partial && steps.date === today ? "Steps so far" : "Steps") : "Exercise",
      sub: [
        steps?.partial && steps.date !== today && "partial day",
        steps && exercise && `${nf(exercise.value)} min exercise`,
        steps?.avg !== undefined && `avg ${nf(steps.avg)}`,
        age(lead, today),
      ],
    });
  }
  if (restingHr || hrv) {
    const lead = restingHr ?? hrv!;
    cells.push({
      key: "heart", icon: "heart", trend: trend(lead), value: nf(lead.value), unit: restingHr ? "bpm" : "ms", label: restingHr ? "Resting HR" : "HRV",
      sub: [
        restingHr && hrv && `HRV ${nf(hrv.value)} ms`,
        lead.avg !== undefined && `avg ${nf(lead.avg)}`,
        age(lead, today),
      ],
    });
  }
  if (!cells.length) return null;
  return (
    <section aria-label="Health" className="b-health">
      <h2 className="b-label"><Icon name="pulse" />Health</h2>
      <div className="b-health-row">
        {cells.map((c) => (
          <div key={c.key} className="b-hm">
            <span className="b-hm-value">
              {c.value}
              {c.unit && <span className="b-hm-unit"> {c.unit}</span>}
            </span>
            <span className="b-hm-label">
              <Icon name={c.icon} />
              {c.label}
            </span>
            <span className="b-hm-sub">
              {c.trend && <Icon name={c.trend} className="b-trend" />}
              {c.sub.filter(Boolean).join(" · ")}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function SignIn({ reason }: { reason?: string }) {
  const msg =
    reason === "denied" ? "That Google account isn't allowed on this dashboard."
      : reason === "error" ? "The dashboard couldn't reach the LifeOS API."
        : reason ? "Sign-in didn't complete. Try again."
          : "Sign in with Google to show your Life OS and calendar.";
  return (
    <main className="signin">
      <h1>LifeOS</h1>
      <p>{msg}</p>
      <a href="/api/auth/login">Sign in with Google</a>
    </main>
  );
}
