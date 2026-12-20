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
  pomodoros?: number; // 25-minute blocks, from the Tasks "Pomodoros" number property
};

/** A "Do next" row: one task, or one masked row standing in for a private area's tasks. */
export type NextItem = {
  id: string;
  title: string;
  meta: string; // "Project · Area"
  due?: string;
  overdue?: boolean;
  pomodoros?: number;
  private?: boolean;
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
  line?: string; // one short line: what's next (under ~40 characters)
};

/** One health measure: the latest daily value and the average of the days before it. */
export type HealthValue = {
  value: number;
  date: string; // YYYY-MM-DD of the row the value came from
  avg?: number; // mean of up to 7 earlier days, when at least 2 have a value
  partial?: boolean; // the row is incomplete (today's: "so far")
};

export type Health = {
  sleep?: HealthValue; // hours
  steps?: HealthValue;
  exercise?: HealthValue; // minutes
  restingHr?: HealthValue; // bpm
  hrv?: HealthValue; // ms
};

export type Activity = { at: string; who?: Who; text: string };

export type Dashboard = {
  syncedAt: string;
  status: SyncStatus;
  source: "sample" | "live";
  timeZone: string;
  /** One sentence written by an agent for today; absent when none was written. */
  headline?: string;
  doNext: NextItem[];
  tomorrow: CalendarEvent[];
  today: { done: number; open: number; overdue: number; focus: Task[] };
  tasks: Task[]; // open tasks, for area filtering on the client
  events: CalendarEvent[];
  projects: Project[];
  projectCounts: { active: number; paused: number };
  areas: { name: string; openTasks: number }[];
  activity: Activity[];
  /** Daily metrics from the Health Metrics data source; absent when unavailable. */
  health?: Health;
  errors?: string[];
};

export type DayCalendar = {
  day: string; // YYYY-MM-DD
  events: CalendarEvent[];
  calendars: string[];
};
