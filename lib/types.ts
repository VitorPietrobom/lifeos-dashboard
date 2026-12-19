// LifeOS API data contract (see the "Build LifeOS Dashboard V1" handoff in Notion).

export type Who = "Me" | "Claude" | "Claude Code" | "ChatGPT" | "Muse" | "Instinct" | "AI" | string;

export type SyncStatus = "synced" | "stale" | "error";

export type Task = {
  id: string;
  title: string;
  area?: string;
  project?: string;
  status: "To do" | "Doing" | "Needs you" | "Blocked" | "Done" | string;
  assignedTo?: Who;
  due?: string; // ISO date
  overdue?: boolean;
  note?: string;
};

export type CalendarEvent = {
  id: string;
  start: string; // ISO datetime, or YYYY-MM-DD for all-day
  end: string;
  allDay?: boolean;
  title: string;
  location?: string;
  calendar?: string;
  changedBy?: Who;
};

export type Project = {
  id: string;
  name: string;
  area?: string;
  status: string;
  brief?: string;
  nextAction?: string;
  lastChange?: { who?: Who; at: string };
  openTasks?: { title: string; who?: Who }[];
};

export type Activity = { at: string; who?: Who; text: string };

export type Dashboard = {
  syncedAt: string;
  status: SyncStatus;
  source: "sample" | "live";
  timeZone: string;
  today: { done: number; open: number; overdue: number; focus: Task[] };
  tasks: Task[]; // open tasks, for area filtering on the client
  events: CalendarEvent[];
  projects: Project[];
  projectCounts: { active: number; paused: number };
  areas: { name: string; openTasks: number }[];
  activity: Activity[];
  errors?: string[];
};

export type DayCalendar = {
  day: string; // YYYY-MM-DD
  events: CalendarEvent[];
  calendars: string[];
};
