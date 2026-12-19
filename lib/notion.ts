import "server-only";
import { Client } from "@notionhq/client";
import type { Activity, Project, Task } from "./types";
import { ymdIn } from "./time";

// Reads Life OS from Notion with an internal integration token (NOTION_TOKEN).
// The integration must be shared with the Tasks, Projects and Areas databases.

const DS = {
  tasks: process.env.NOTION_TASKS_DS || "43b0452e-03e8-8195-876d-000ba7b7533c",
  projects: process.env.NOTION_PROJECTS_DS || "43b0452e-03e8-8139-b5e7-000beea65c8d",
  areas: process.env.NOTION_AREAS_DS || "43b0452e-03e8-815a-8ee2-000b58a12d65",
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

const userNames = new Map<string, string>();
/** "Me" for a person, the bot's name for an integration (e.g. Claude). */
async function whoIs(user: Page): Promise<string | undefined> {
  if (!user?.id) return undefined;
  if (userNames.has(user.id)) return userNames.get(user.id);
  try {
    const u: Page = await notion().users.retrieve({ user_id: user.id });
    const name = u.type === "person" ? "Me" : u.name || undefined;
    if (name) userNames.set(user.id, name);
    return name;
  } catch {
    return undefined;
  }
}

export type NotionSnapshot = {
  tasks: Task[]; // open tasks, priority order
  doneToday: number;
  areas: { name: string; openTasks: number }[];
  projects: Project[]; // active, most recently changed first
  projectCounts: { active: number; paused: number };
  activity: Activity[];
};

export async function readNotion(now = new Date()): Promise<NotionSnapshot> {
  const [areaPages, projectPages, taskPages] = await Promise.all([
    queryAll(DS.areas, 200),
    queryAll(DS.projects, 500),
    queryAll(DS.tasks, 1500),
  ]);
  const today = ymdIn(now);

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

  const projects: Project[] = await Promise.all(
    activeProjects.slice(0, 12).map(async (p) => {
      const name = text(prop(p, "Name"));
      return {
        id: p.id,
        name,
        area: projectArea(p),
        status: statusOf(p),
        brief: text(prop(p, "Brief")) || undefined,
        nextAction: text(prop(p, "Next action")) || undefined,
        lastChange: { who: await whoIs(p.last_edited_by), at: p.last_edited_time },
        openTasks: open.filter((t) => t.project === name).slice(0, 6).map((t) => ({ title: t.title, who: t.assignedTo })),
      };
    }),
  );

  // Activity: recent task completions/creations and project edits from the last 3 days.
  const since = now.getTime() - 3 * 86_400_000;
  const recent: (Activity & { _t: number })[] = [];
  for (const t of allTasks) {
    if (t.status === "Done" && Date.parse(t._edited) > since) {
      recent.push({ at: t._edited, _t: Date.parse(t._edited), who: t._executedBy ?? t.assignedTo, text: `Finished ${t.title}` });
    } else if (Date.parse(t._created) > since) {
      recent.push({ at: t._created, _t: Date.parse(t._created), who: await whoIs(t._page.created_by), text: `Added ${t.title}` });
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
    return t;
  };

  return {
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
