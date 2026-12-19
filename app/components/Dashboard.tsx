"use client";

import { useCallback, useEffect, useState } from "react";
import type { Activity, CalendarEvent, Dashboard as Data, DayCalendar, Project, Task } from "@/lib/types";

const REFRESH_MS = 60_000;
const STALE_MS = 5 * 60_000;
const H0 = 7;
const H1 = 23;
const SPAN = H1 - H0;
const ROW = 60;

type Drawer = { type: "project"; id: string } | { type: "task"; id: string } | { type: "day" } | null;

// ---------- time helpers (always in the dashboard's zone) ----------
function parts(d: Date, tz: string) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "00";
  return { ymd: `${g("year")}-${g("month")}-${g("day")}`, h: Number(g("hour")), m: Number(g("minute")) };
}
const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (d: Date, tz: string) => { const p = parts(d, tz); return `${pad(p.h)}:${pad(p.m)}`; };
const hourOf = (d: Date, tz: string) => { const p = parts(d, tz); return p.h + p.m / 60; };
const fmtH = (h: number) => `${pad(Math.floor(h))}:${pad(Math.round((h % 1) * 60))}`;

function ago(iso: string, now: Date, tz: string): string {
  const d = new Date(iso);
  const mins = Math.round((now.getTime() - d.getTime()) / 60_000);
  const today = parts(now, tz).ymd;
  const yest = parts(new Date(now.getTime() - 86_400_000), tz).ymd;
  const day = parts(d, tz).ymd;
  if (day === today) return hhmm(d, tz);
  if (day === yest) return "Yest.";
  if (mins < 7 * 1440) return d.toLocaleDateString("en-GB", { timeZone: tz, weekday: "short" });
  return d.toLocaleDateString("en-GB", { timeZone: tz, day: "numeric", month: "short" });
}

function sinceLabel(iso: string, now: Date) {
  const mins = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  return `${Math.round(mins / 60)} h ago`;
}

type Phase = "past" | "now" | "future";
function phase(ev: CalendarEvent, now: Date, isToday: boolean): Phase {
  if (!isToday) return "future";
  const s = Date.parse(ev.start), e = Date.parse(ev.end), t = now.getTime();
  return e <= t ? "past" : s <= t ? "now" : "future";
}

// ---------- data ----------
type LoadState =
  | { kind: "loading" }
  | { kind: "signin"; reason?: string }
  | { kind: "ready"; data: Data; failed: boolean };

export default function Dashboard() {
  const [now, setNow] = useState<Date | null>(null);
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [syncing, setSyncing] = useState(false);
  const [area, setArea] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<Drawer>(null);

  const load = useCallback(async (force = false) => {
    setSyncing(true);
    try {
      const res = await fetch(`/api/dashboard${force ? "?force=1" : ""}`, { cache: "no-store" });
      if (res.status === 401) {
        const reason = new URLSearchParams(window.location.search).get("auth") ?? undefined;
        setState({ kind: "signin", reason });
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as Data;
      setState({ kind: "ready", data, failed: false });
    } catch {
      setState((s) => (s.kind === "ready" ? { ...s, failed: true } : { kind: "signin", reason: "error" }));
    } finally {
      setSyncing(false);
      setNow(new Date());
    }
  }, []);

  // Data every 60 s; the clock ticks on the minute boundary.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    const data = setInterval(() => load(), REFRESH_MS);
    let clock: ReturnType<typeof setInterval> | undefined;
    const align = setTimeout(() => {
      setNow(new Date());
      clock = setInterval(() => setNow(new Date()), 60_000);
    }, 60_000 - (Date.now() % 60_000));
    return () => { clearInterval(data); clearTimeout(align); if (clock) clearInterval(clock); };
  }, [load]);

  if (state.kind === "loading" || !now) return <main className="shell" aria-busy="true" />;
  if (state.kind === "signin") return <SignIn reason={state.reason} />;

  const { data, failed } = state;
  const tz = data.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const close = () => setDrawer(null);

  const stale = now.getTime() - Date.parse(data.syncedAt) > STALE_MS;
  const sync = syncing
    ? { dot: "var(--ink-25)", label: "Syncing…", action: "Refresh" }
    : failed || data.status === "error"
      ? { dot: "transparent", label: "Sync failed", action: "Retry" }
      : stale
        ? { dot: "transparent", label: `Stale · last sync ${sinceLabel(data.syncedAt, now)}`, action: "Refresh" }
        : { dot: "var(--ink)", label: `Synced ${sinceLabel(data.syncedAt, now)}${data.source === "sample" ? " · sample data" : ""}`, action: "Refresh" };

  const focusSrc = (area ? data.tasks.filter((t) => t.area === area) : data.tasks).slice(0, 3);
  const projSrc = (area ? data.projects.filter((p) => p.area === area) : data.projects).slice(0, 4);

  return (
    <main className="shell">
      <header className="header">
        <div className="brand">LifeOS</div>
        <div className="sync" role="status">
          <span className="sync-dot" aria-hidden="true" style={{ background: sync.dot }} />
          {sync.label}
        </div>
        <button className="btn-ghost" onClick={() => load(true)}>{sync.action}</button>
      </header>

      <div className="grid">
        <section aria-label="Today" className="col">
          <Today data={data} now={now} tz={tz} onOpenDay={() => setDrawer({ type: "day" })} />
          <div className="list">
            <div className="section-head">
              <h2 className="caps">Focus</h2>
              <span className="muted">{area ?? `${focusSrc.length} of ${data.tasks.length} open`}</span>
            </div>
            {focusSrc.length === 0 && <div className="empty">Nothing to focus on</div>}
            {focusSrc.map((t) => (
              <button key={t.id} className="row focus-row" onClick={() => setDrawer({ type: "task", id: t.id })}>
                <span className="box" aria-hidden="true" />
                <span className="focus-title">{t.title}</span>
                <span className={`tag${t.overdue ? " over" : ""}`}>{t.overdue ? "Overdue" : tagFor(t.assignedTo)}</span>
              </button>
            ))}
          </div>
        </section>

        <section aria-label="Projects and areas" className="col">
          <div className="list">
            <div className="section-head">
              <h2 className="caps">Projects</h2>
              <span className="muted">{area ?? `${data.projectCounts.active} active · ${data.projectCounts.paused} paused`}</span>
            </div>
            {projSrc.length === 0 && <div className="empty">No active projects</div>}
            {projSrc.map((p) => (
              <button key={p.id} className="row project-row" onClick={() => setDrawer({ type: "project", id: p.id })}>
                <div className="project-main">
                  <div className="project-name">{p.name}</div>
                  {p.nextAction && <div className="project-next">{p.nextAction}</div>}
                </div>
                {p.lastChange && <div className="project-by">{byLine(p.lastChange, now, tz)}</div>}
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
              </button>
            ))}
          </div>

          <div className="list">
            <div className="section-head">
              <h2 className="caps">Areas · open tasks</h2>
              {area && <button className="btn-ghost" onClick={() => setArea(null)}>Show all</button>}
            </div>
            <div className="areas">
              {data.areas.map((a) => (
                <button key={a.name} className="area" aria-pressed={area === a.name} onClick={() => setArea(area === a.name ? null : a.name)}>
                  <span className="display n">{a.openTasks}</span>
                  <span className="name">{a.name}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        <section aria-label="Recent activity" className="col">
          <div className="list">
            <div className="section-head"><h2 className="caps">Recent</h2></div>
            {data.activity.length === 0 && <div className="empty">Nothing changed recently</div>}
            {data.activity.slice(0, 6).map((e: Activity, i) => (
              <div key={i} className={`act${i >= 3 ? " extra" : ""}`}>
                <span className="t">{ago(e.at, now, tz)}</span>
                <span className="w">{e.who ?? ""}</span>
                <span className="x">{e.text}</span>
              </div>
            ))}
          </div>
          <div className="private"><span>Journal · private</span><span>Health · private</span><span>Finance · private</span></div>
          {data.source === "live" && (
            <form action="/api/auth/logout" method="post" className="private">
              <button className="btn-ghost" style={{ padding: 0 }}>Sign out</button>
            </form>
          )}
        </section>
      </div>

      {drawer?.type === "project" && <ProjectPanel p={data.projects.find((x) => x.id === drawer.id)} now={now} tz={tz} onClose={close} />}
      {drawer?.type === "task" && <TaskPanel t={data.tasks.find((x) => x.id === drawer.id)} onClose={close} />}
      {drawer?.type === "day" && <DayPanel now={now} tz={tz} onClose={close} />}
    </main>
  );
}

function tagFor(who?: string) {
  if (!who) return "";
  return who === "Me" ? "Me" : "AI";
}
function byLine(c: { who?: string; at: string }, now: Date, tz: string) {
  const when = ago(c.at, now, tz);
  return c.who ? `${c.who} · ${when}` : when;
}

// ---------- Today block ----------
function Today({ data, now, tz, onOpenDay }: { data: Data; now: Date; tz: string; onOpenDay: () => void }) {
  const timed = data.events.filter((e) => !e.allDay);
  const nowH = hourOf(now, tz);
  const cur = timed.find((e) => phase(e, now, true) === "now");
  const nxt = timed.find((e) => Date.parse(e.start) > now.getTime());
  let next = { label: "Next", time: "—", title: "Nothing else today", when: "" };
  if (cur) next = { label: "Now", time: hhmm(new Date(cur.start), tz), title: cur.title, when: `until ${hhmm(new Date(cur.end), tz)}` };
  else if (nxt) {
    const mins = Math.round((Date.parse(nxt.start) - now.getTime()) / 60_000);
    next = { label: "Next", time: hhmm(new Date(nxt.start), tz), title: nxt.title, when: mins < 60 ? `in ${mins} min` : `in ${Math.floor(mins / 60)} h ${pad(mins % 60)}` };
  }

  const pct = (h: number) => `${((Math.min(Math.max(h, H0), H1) - H0) / SPAN) * 100}%`;
  const total = data.today.done + data.today.open + data.today.overdue;
  const seg = (v: number) => (total ? (v / total) * 100 : 0);

  return (
    <>
      <div className="clock-row">
        <div className="display clock">{hhmm(now, tz)}</div>
        <div className="date">
          <div className="wd">{now.toLocaleDateString("en-GB", { timeZone: tz, weekday: "long" })}</div>
          <div className="d">{now.toLocaleDateString("en-GB", { timeZone: tz, day: "numeric", month: "long" })}</div>
        </div>
      </div>

      <button className="next" onClick={onOpenDay} aria-label="Open today's calendar">
        <span className="next-line">
          <span className="caps next-label">{next.label}</span>
          <span className="display next-time">{next.time}</span>
          <span className="next-title">{next.title}</span>
          {next.when && <span className="next-when">{next.when}</span>}
        </span>
        <span className="strip">
          {timed.map((e) => {
            const s = hourOf(new Date(e.start), tz), en = hourOf(new Date(e.end), tz) || 24;
            if (en <= H0 || s >= H1) return null;
            const ph = phase(e, now, true);
            const left = pct(s);
            const width = `calc(${pct(en)} - ${left})`;
            const style = ph === "now"
              ? { background: "var(--ink)", borderColor: "var(--ink)" }
              : ph === "past"
                ? { background: "var(--surface-sunken)", borderColor: "var(--hairline)" }
                : { background: "#fff", borderColor: "var(--ink)" };
            return <span key={e.id} className="strip-block" style={{ left, width, ...style }} />;
          })}
          {nowH >= H0 && nowH <= H1 && <span className="now-line" aria-hidden="true" style={{ left: pct(nowH) }} />}
        </span>
        <span className="ticks">
          {[8, 12, 16, 20].map((h) => <span key={h} style={{ left: pct(h) }}>{pad(h)}</span>)}
        </span>
      </button>

      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="count-row">
          <div style={{ display: "flex", alignItems: "baseline", gap: 14 }}>
            <span className="display count">{data.today.done}</span>
            <span style={{ fontSize: 22 }} className="muted">of {total} tasks</span>
          </div>
          <div style={{ fontSize: 17 }} className="muted">Done {data.today.done} · Open {data.today.open} · Overdue {data.today.overdue}</div>
        </div>
        <div className="bar" role="img" aria-label={`${data.today.done} done, ${data.today.open} open, ${data.today.overdue} overdue`}>
          {seg(data.today.done) > 0 && <span style={{ width: `${seg(data.today.done)}%`, background: "var(--data-ink)" }} />}
          {seg(data.today.open) > 0 && <span style={{ width: `${seg(data.today.open)}%`, background: "var(--data-blush)" }} />}
          {seg(data.today.overdue) > 0 && <span style={{ width: `${seg(data.today.overdue)}%`, background: "var(--data-orange)" }} />}
        </div>
      </div>
    </>
  );
}

// ---------- Panels (read-only) ----------
function Overlay({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="overlay">
      <button className="scrim" aria-label="Close panel" onClick={onClose} />
      <aside className="panel" aria-label={label}>{children}</aside>
    </div>
  );
}

function ProjectPanel({ p, now, tz, onClose }: { p?: Project; now: Date; tz: string; onClose: () => void }) {
  if (!p) return null;
  return (
    <Overlay label={p.name} onClose={onClose}>
      <div className="panel-top">
        <span className="caps">{[p.area, p.status].filter(Boolean).join(" · ")}</span>
        <button className="btn-secondary" onClick={onClose}>Close</button>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <h2 className="display">{p.name}</h2>
        {p.brief && <p className="brief">{p.brief}</p>}
      </div>
      {p.nextAction && (
        <div className="next-block"><span className="caps">Next action</span><span className="v">{p.nextAction}</span></div>
      )}
      <div className="facts">
        {p.lastChange && <div><span className="k">Last update</span><span className="v">{byLine(p.lastChange, now, tz)}</span></div>}
        <div><span className="k">Open tasks</span><span className="v">{p.openTasks?.length ?? 0}</span></div>
        {p.area && <div><span className="k">Area</span><span className="v">{p.area}</span></div>}
        <div><span className="k">Revenue</span><span className="v">Private</span></div>
      </div>
      {!!p.openTasks?.length && (
        <div className="list">
          <span className="caps" style={{ paddingBottom: 12, borderBottom: "1px solid var(--hairline)" }}>Open tasks</span>
          {p.openTasks.map((t, i) => (
            <div key={i} className="row" style={{ minHeight: 64 }}>
              <span className="box" style={{ width: 16, height: 16 }} aria-hidden="true" />
              <span style={{ flex: "1 1 auto", fontSize: 20 }}>{t.title}</span>
              {t.who && <span className="tag">{t.who}</span>}
            </div>
          ))}
        </div>
      )}
      <div className="panel-foot">Notion · view only{p.lastChange ? ` · last change ${byLine(p.lastChange, now, tz)}` : ""}</div>
    </Overlay>
  );
}

function TaskPanel({ t, onClose }: { t?: Task; onClose: () => void }) {
  if (!t) return null;
  const sensitive = /finance|health/i.test(t.area ?? "");
  return (
    <Overlay label={t.title} onClose={onClose}>
      <div className="panel-top">
        <span className="caps">Task{t.area ? ` · ${t.area}` : ""}</span>
        <button className="btn-secondary" onClick={onClose}>Close</button>
      </div>
      <h2 className="display">{t.title}</h2>
      <div className="next-block">
        <span className="caps">Notes</span>
        <span className="v">{sensitive ? "Details hidden on this screen." : t.note || "No notes."}</span>
      </div>
      <div className="facts">
        <div><span className="k">Status</span><span className="v">{t.overdue ? "Overdue" : t.status}</span></div>
        {t.assignedTo && <div><span className="k">Who</span><span className="v">{t.assignedTo}</span></div>}
        {t.project && <div><span className="k">Project</span><span className="v">{t.project}</span></div>}
        {t.due && <div><span className="k">Do date</span><span className="v">{t.due.slice(0, 10)}</span></div>}
      </div>
      <div className="panel-foot">Notion · view only</div>
    </Overlay>
  );
}

function DayPanel({ now, tz, onClose }: { now: Date; tz: string; onClose: () => void }) {
  const [which, setWhich] = useState<"today" | "tomorrow">("today");
  const [day, setDay] = useState<DayCalendar | null>(null);
  const [err, setErr] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/calendar?day=${which}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((d: DayCalendar) => { if (live) { setDay(d); setErr(false); } })
      .catch(() => live && setErr(true));
    return () => { live = false; };
  }, [which]);

  const isToday = which === "today";
  const date = new Date(now.getTime() + (isToday ? 0 : 86_400_000));
  const events = day?.events ?? [];
  const allDay = events.filter((e) => e.allDay);
  const timed = events.filter((e) => !e.allDay);
  const nowH = hourOf(now, tz);

  return (
    <Overlay label="Day calendar" onClose={onClose}>
      <div className="panel-top">
        <span className="caps">Google Calendar{day?.calendars.length ? ` · ${day.calendars.join(", ")}` : ""}</span>
        <button className="btn-secondary" onClick={onClose}>Close</button>
      </div>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 24, flexWrap: "wrap" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <h2 className="display">{date.toLocaleDateString("en-GB", { timeZone: tz, weekday: "long" })}</h2>
          <span style={{ fontSize: 22 }} className="muted">
            {date.toLocaleDateString("en-GB", { timeZone: tz, day: "numeric", month: "long" })}
            {day ? ` · ${timed.length} events` : ""}
          </span>
        </div>
        <div className="seg" role="group" aria-label="Day">
          <button aria-pressed={isToday} onClick={() => setWhich("today")}>Today</button>
          <button aria-pressed={!isToday} onClick={() => setWhich("tomorrow")}>Tomorrow</button>
        </div>
      </div>
      {err && <div className="empty">Calendar unavailable.</div>}
      {allDay.map((e) => (
        <div key={e.id} style={{ display: "flex", alignItems: "center", gap: 20, padding: "14px 0", borderTop: "1px solid var(--hairline)", borderBottom: "1px solid var(--hairline)" }}>
          <span className="caps" style={{ width: 56 }}>All day</span>
          <span style={{ fontSize: 20 }}>{e.title}</span>
        </div>
      ))}
      <div className="day-grid" style={{ height: SPAN * ROW }}>
        {Array.from({ length: SPAN }, (_, i) => (
          <div key={i} className="hour" style={{ top: i * ROW }}><span>{pad(H0 + i)}</span></div>
        ))}
        {timed.map((e) => {
          const s = Math.max(hourOf(new Date(e.start), tz), H0);
          const en = Math.min(hourOf(new Date(e.end), tz) || 24, H1);
          if (en <= H0 || s >= H1) return null;
          const short = en - s < 1.5;
          const ph = phase(e, now, isToday);
          const meta = [e.location, e.changedBy && `by ${e.changedBy}`].filter(Boolean).join(" · ");
          return (
            <div key={e.id} className={`ev ${ph}`} style={{
              top: (s - H0) * ROW, height: Math.max((en - s) * ROW, 44),
              flexDirection: short ? "row" : "column", justifyContent: short ? "space-between" : "center",
              alignItems: short ? "center" : "flex-start", gap: short ? 16 : 4,
            }}>
              <span className="t">{e.title}</span>
              <span className="m">{fmtH(hourOf(new Date(e.start), tz))}–{fmtH(hourOf(new Date(e.end), tz))}{meta ? ` · ${meta}` : ""}</span>
            </div>
          );
        })}
        {isToday && nowH >= H0 && nowH <= H1 && (
          <div aria-hidden="true" style={{ position: "absolute", left: 56, right: 0, top: (nowH - H0) * ROW, height: 2, background: "var(--data-orange)" }} />
        )}
      </div>
      <div className="panel-foot">Google Calendar · view only · changes come from you or your agents</div>
    </Overlay>
  );
}

// ---------- Sign-in ----------
function SignIn({ reason }: { reason?: string }) {
  const msg =
    reason === "denied" ? "That Google account isn't allowed on this dashboard."
      : reason === "error" ? "The dashboard couldn't reach the LifeOS API."
        : reason ? "Sign-in didn't complete. Try again."
          : "Sign in with Google to show your Life OS and calendar.";
  return (
    <main className="signin">
      <div className="brand">LifeOS</div>
      <h1 className="display">Sign in</h1>
      <p>{msg}</p>
      <a href="/api/auth/login">Sign in with Google</a>
    </main>
  );
}
