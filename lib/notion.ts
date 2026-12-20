import "server-only";
import { Client } from "@notionhq/client";
import type { Activity, Health, HealthValue, NextItem, Project, Task } from "./types";
import { addDays, ymdIn } from "./time";

// Reads Life OS from Notion with an internal integration token (NOTION_TOKEN).
// The integration must be shared with the Tasks, Projects and Areas databases.

const DS = {
  tasks: process.env.NOTION_TASKS_DS || "43b0452e-03e8-8195-876d-000ba7b7533c",
  projects: process.env.NOTION_PROJECTS_DS || "43b0452e-03e8-8139-b5e7-000beea65c8d",
  areas: process.env.NOTION_AREAS_DS || "43b0452e-03e8-815a-8ee2-000b58a12d65",
  /** Optional "Daily brief" data source (Date + Headline), written by an agent each morning. */
  brief: process.env.NOTION_BRIEF_DS || "",
  /** "Health Metrics": one row per day (Apple Health / WHOOP summaries). */
  health: process.env.NOTION_HEALTH_DS || "43b0452e-03e8-8123-8112-000b54507698",
};

export function notionConfigured() {
  return !!process.env.NOTION_TOKEN;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Page = any;

let client: Client | null = null;
function notion() {
  client ??= new Client({ auth: process.env.NOTION_TOKEN });
  return client;
}

async function queryAll(dataSourceId: string, max = 1000): Promise<Page[]> {
  const out: Page[] = [];
  let cursor: string | undefined;
  do {
    const res = await notion().dataSources.query({ data_source_id: dataSourceId, start_cursor: cursor, page_size: 100 });
    out.push(...res.results.filter((r: Page) => r.object === "page" && !r.in_trash && !r.archived));
    cursor = res.has_more ? (res.next_cursor ?? undefined) : undefined;
  } while (cursor && out.length < max);
  return out;
}

function prop(page: Page, name: string): Page {
  return page.properties?.[name];
}
function text(p: Page): string {
  if (!p) return "";
  const rich = p.title ?? p.rich_text;
  if (Array.isArray(rich)) return rich.map((r: Page) => r.plain_text).join("").trim();
  return "";
}
function choice(p: Page): string | undefined {
  return p?.select?.name ?? p?.status?.name ?? undefined;
}
function relationIds(p: Page): string[] {
  return Array.isArray(p?.relation) ? p.relation.map((r: Page) => r.id) : [];
}
function dateStart(p: Page): string | undefined {
  return p?.date?.start ?? undefined;
}
function num(p: Page): number | undefined {
  return typeof p?.number === "number" ? p.number : undefined;
}
/** "Viral Studio (Roblox tycoon)" -> "Viral Studio" */
export const shortName = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, "") || name;

/** Today's agent-written headline from the optional Daily brief data source. */
async function readHeadline(today: string): Promise<string | undefined> {
  if (!DS.brief) return undefined;
  const res = await notion().dataSources.query({
    data_source_id: DS.brief,
    filter: { property: "Date", date: { equals: today } },
    page_size: 1,
  });
  const page: Page = res.results[0];
  return page ? text(prop(page, "Headline")) || undefined : undefined;
}

/**
 * Latest sleep, steps, exercise and heart values from Health Metrics, each with
 * the average of up to 7 earlier days. Example rows are ignored; a Partial row
 * for today counts as "so far" and is left out of the averages.
 */
export async function readHealth(now = new Date()): Promise<Health | undefined> {
  if (!DS.health) return undefined;
  const today = ymdIn(now);
  const res = await notion().dataSources.query({
    data_source_id: DS.health,
    filter: { property: "Date", date: { on_or_after: addDays(today, -8) } },
    sorts: [{ property: "Date", direction: "descending" }],
    page_size: 20,
  });
  const rows = (res.results as Page[])
    .filter((r) => r.object === "page" && !r.in_trash && !r.archived)
    .map((r) => ({ r, date: dateStart(prop(r, "Date"))?.slice(0, 10), quality: choice(prop(r, "Data Quality")) }))
    .filter((x): x is typeof x & { date: string } => !!x.date && x.date <= today && x.quality !== "Example");

  const pick = (name: string): HealthValue | undefined => {
    const vals = rows
      .map((x) => ({ date: x.date, value: num(prop(x.r, name)), partial: x.quality === "Partial" }))
      .filter((v): v is typeof v & { value: number } => v.value !== undefined);
    if (!vals.length) return undefined;
    // Today's partial row is "so far"; an older partial row only stands in when nothing complete exists.
    const latest = vals.find((v) => !v.partial || v.date === today) ?? vals[0];
    const rest = vals.filter((v) => v !== latest && v.date < latest.date);
    const earlier = rest.filter((v) => !v.partial).slice(0, 7).map((v) => v.value);
    const avg = earlier.length >= 2 ? earlier.reduce((a, b) => a + b, 0) / earlier.length : undefined;
    return { value: latest.value, date: latest.date, avg, partial: latest.partial || undefined };
  };

  const health: Health = {
    sleep: pick("Sleep (hours)"),
    steps: pick("Steps"),
    exercise: pick("Exercise Minutes"),
    restingHr: pick("Resting HR (bpm)"),
    hrv: pick("HRV (ms)"),
  };
  return Object.values(health).some(Boolean) ? health : undefined;
}

const userNames = new Map<string, string | undefined>();
/**
 * The bot's name for an integration edit (e.g. a Claude connector), otherwise undefined.
 * Edits made through Notion's MCP connector are attributed to the human account, so a
 * person can't be told apart from an agent: we omit provenance rather than guess "Me".
 */
async function botName(user: Page): Promise<string | undefined> {
  if (!user?.id) return undefined;
  if (userNames.has(user.id)) return userNames.get(user.id);
  try {
    const u: Page = await notion().users.retrieve({ user_id: user.id });
    const name = u.type === "bot" ? u.name || undefined : undefined;
    userNames.set(user.id, name);
    return name;
  } catch {
    return undefined;
  }
}

/** Areas whose details never appear on the screen. */
const PRIVATE_AREA = /finan|health|sa[uú]de|journal|di[aá]rio/i;
export const isPrivateArea = (area?: string) => !!area && PRIVATE_AREA.test(area);

export type NotionSnapshot = {
  tasks: Task[]; // open tasks, priority order
  doneToday: number;
  areas: { name: string; openTasks: number }[];
  projects: Project[]; // active, most recently changed first
  projectCounts: { active: number; paused: number };
  activity: Activity[];
  doNext: NextItem[];
  headline?: string;
};

export async function readNotion(now = new Date()): Promise<NotionSnapshot> {
  const today = ymdIn(now);
  const [areaPages, projectPages, taskPages, headline] = await Promise.all([
    queryAll(DS.areas, 200),
    queryAll(DS.projects, 500),
    queryAll(DS.tasks, 1500),
    readHeadline(today).catch(() => undefined),
  ]);

  const areaName = new Map<string, string>(areaPages.map((a) => [a.id, text(prop(a, "Name"))]));
  const projectById = new Map<string, Page>(projectPages.map((p) => [p.id, p]));
  const projectArea = (p: Page) => areaName.get(relationIds(prop(p, "Area"))[0] ?? "");

  const allTasks = taskPages.map((t) => {
    const projectPage = projectById.get(relationIds(prop(t, "Project"))[0] ?? "");
    const due = dateStart(prop(t, "Do date"));
    const status = choice(prop(t, "Status")) ?? "To do";
    const dueDay = due?.slice(0, 10);
    const task: Task & { _edited: string; _created: string; _executedBy?: string; _page: Page } = {
      id: t.id,
      title: text(prop(t, "Name")) || "Untitled",
      area: areaName.get(relationIds(prop(t, "Area"))[0] ?? "") || (projectPage ? projectArea(projectPage) : undefined),
      project: projectPage ? text(prop(projectPage, "Name")) : undefined,
      status,
      assignedTo: choice(prop(t, "Assigned to")),
      due,
      overdue: status !== "Done" && !!dueDay && dueDay < today,
      note: text(prop(t, "Notes")) || undefined,
      pomodoros: num(prop(t, "Pomodoros")),
      _edited: t.last_edited_time,
      _created: t.created_time,
      _executedBy: choice(prop(t, "Executed by")),
      _page: t,
    };
    return task;
  });

  const open = allTasks.filter((t) => t.status !== "Done");
  const doneToday = allTasks.filter((t) => t.status === "Done" && ymdIn(new Date(t._edited)) === today).length;

  // Focus order: overdue, then due today, Doing, Needs you, then the rest by due date.
  const rank = (t: Task) =>
    t.overdue ? 0 : t.due?.slice(0, 10) === today ? 1 : t.status === "Doing" ? 2 : t.status === "Needs you" ? 3 : t.due ? 4 : 5;
  open.sort((a, b) => rank(a) - rank(b) || (a.due ?? "9").localeCompare(b.due ?? "9"));

  const openByArea = new Map<string, number>();
  for (const t of open) if (t.area) openByArea.set(t.area, (openByArea.get(t.area) ?? 0) + 1);
  const areas = areaPages
    .map((a) => text(prop(a, "Name")))
    .filter((n) => n && !/journal|health log|private/i.test(n))
    .map((name) => ({ name, openTasks: openByArea.get(name) ?? 0 }));

  const statusOf = (p: Page) => choice(prop(p, "Status")) ?? "Idea";
  const activeProjects = projectPages
    .filter((p) => statusOf(p) === "Active")
    .sort((a, b) => b.last_edited_time.localeCompare(a.last_edited_time));

  // Private areas (Finance, Health, Journal) are masked here, on the server,
  // so their details never reach the browser.
  const label = (t: Task) => (isPrivateArea(t.area) ? `${t.area} · private` : t.title);

  const projects: Project[] = await Promise.all(
    activeProjects.slice(0, 12).map(async (p) => {
      const name = text(prop(p, "Name"));
      const area = projectArea(p);
      const priv = isPrivateArea(area);
      return {
        id: p.id,
        name,
        area,
        status: statusOf(p),
        brief: priv ? undefined : text(prop(p, "Brief")) || undefined,
        nextAction: priv ? "Private" : text(prop(p, "Next action")) || undefined,
        lastChange: { who: await botName(p.last_edited_by), at: p.last_edited_time },
        openTasks: open.filter((t) => t.project === name).slice(0, 6).map((t) => ({ title: label(t), who: t.assignedTo })),
        line: priv ? "Private" : text(prop(p, "Next action")) || undefined,
      };
    }),
  );

  // Activity: recent task completions/creations and project edits from the last 3 days.
  // "who" comes from the task's own Executed by field, or the integration that made the change.
  const since = now.getTime() - 3 * 86_400_000;
  const recent: (Activity & { _t: number })[] = [];
  for (const t of allTasks) {
    const what = isPrivateArea(t.area) ? `a ${t.area} task` : t.title;
    if (t.status === "Done" && Date.parse(t._edited) > since) {
      recent.push({ at: t._edited, _t: Date.parse(t._edited), who: t._executedBy, text: `Finished ${what}` });
    } else if (Date.parse(t._created) > since) {
      recent.push({ at: t._created, _t: Date.parse(t._created), who: await botName(t._page.created_by), text: `Added ${what}` });
    }
  }
  for (const p of projects) {
    if (p.lastChange && Date.parse(p.lastChange.at) > since) {
      recent.push({ at: p.lastChange.at, _t: Date.parse(p.lastChange.at), who: p.lastChange.who, text: `Updated ${p.name}` });
    }
  }
  const activity = recent
    .sort((a, b) => b._t - a._t)
    .slice(0, 6)
    .map(({ at, who, text }) => ({ at, who, text }));

  const strip = ({ _edited, _created, _executedBy, _page, ...t }: (typeof allTasks)[number]): Task => {
    void _edited; void _created; void _executedBy; void _page;
    if (!isPrivateArea(t.area)) return t;
    return { ...t, title: label(t), note: undefined, project: undefined };
  };

  // Do next: my own actionable tasks. Overdue first (oldest first), then due today,
  // then by project (most recently active project first), then Doing before To do.
  const projRank = new Map<string, number>(activeProjects.map((p, i) => [text(prop(p, "Name")), i]));
  const urgency = (t: Task) => (t.overdue ? 0 : t.due?.slice(0, 10) === today ? 1 : 2);
  const candidates = open
    .filter((t) => (!t.assignedTo || t.assignedTo === "Me") && t.status !== "Blocked")
    .sort(
      (a, b) =>
        urgency(a) - urgency(b) ||
        (urgency(a) === 0 ? (a.due ?? "").localeCompare(b.due ?? "") : 0) ||
        (projRank.get(a.project ?? "") ?? 999) - (projRank.get(b.project ?? "") ?? 999) ||
        (a.status === "Doing" ? 0 : 1) - (b.status === "Doing" ? 0 : 1) ||
        (a.due ?? "9").localeCompare(b.due ?? "9"),
    );
  // A private area's tasks collapse into one masked row ("2 Finance tasks"), so they
  // keep their place in the order without showing any detail.
  const doNext: NextItem[] = [];
  const groups = new Map<string, NextItem & { n: number }>();
  for (const t of candidates) {
    if (isPrivateArea(t.area)) {
      const g = groups.get(t.area!);
      if (g) {
        g.n += 1;
        g.title = `${g.n} ${t.area} tasks`;
        if (t.pomodoros) g.pomodoros = (g.pomodoros ?? 0) + t.pomodoros;
        continue;
      }
      const item = { id: `private-${t.area}`, title: `1 ${t.area} task`, meta: `${t.area} · private`, due: t.due, overdue: t.overdue, pomodoros: t.pomodoros, private: true, n: 1 };
      groups.set(t.area!, item);
      doNext.push(item);
    } else {
      doNext.push({
        id: t.id,
        title: t.title,
        meta: [t.project && shortName(t.project), t.area].filter(Boolean).join(" · "),
        due: t.due,
        overdue: t.overdue,
        pomodoros: t.pomodoros,
      });
    }
  }

  return {
    headline,
    doNext: doNext.slice(0, 3).map((item) => {
      const { n, ...rest } = item as NextItem & { n?: number };
      void n;
      return rest;
    }),
    tasks: open.slice(0, 40).map(strip),
    doneToday,
    areas,
    projects,
    projectCounts: {
      active: projectPages.filter((p) => statusOf(p) === "Active").length,
      paused: projectPages.filter((p) => statusOf(p) === "Paused").length,
    },
    activity,
  };
}
