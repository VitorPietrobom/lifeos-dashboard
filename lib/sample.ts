import type { CalendarEvent, Dashboard, Project, Task } from "./types";
import { addDays, TIME_ZONE, ymdIn, zonedISO } from "./time";

// Placeholder data matching the Claude Design canvas. Used when
// LIFEOS_SAMPLE_DATA=1 or when no credentials are configured.

function minsAgo(now: Date, mins: number) {
  return new Date(now.getTime() - mins * 60_000).toISOString();
}

export function sampleEvents(ymd: string, which: "today" | "tomorrow"): CalendarEvent[] {
  const ev = (id: string, s: number, e: number, title: string, location?: string, changedBy?: string): CalendarEvent => ({
    id,
    start: zonedISO(ymd, s),
    end: zonedISO(ymd, e),
    title,
    location,
    calendar: "Personal",
    changedBy,
  });
  if (which === "today") {
    return [
      ev("e1", 8, 8.75, "Daily training", "Gym"),
      ev("e2", 10.5, 11.5, "Drums practice", undefined, "Claude"),
      ev("e3", 15, 17, "Volleyball", "Parque Ibirapuera"),
      ev("e4", 20, 22, "Dinner with Leo", "Vila Madalena"),
    ];
  }
  return [
    { id: "t0", start: ymd, end: addDays(ymd, 1), allDay: true, title: "Italy trip: trains on sale", calendar: "Personal" },
    ev("t1", 9, 10, "Long run", "Ibirapuera"),
    ev("t2", 14, 15, "Call with Helena", undefined, "ChatGPT"),
    ev("t3", 19, 21, "Movie night", "Home"),
  ];
}

export function sampleDashboard(now = new Date()): Dashboard {
  const today = ymdIn(now);
  const tasks: Task[] = [
    { id: "k1", title: "Send Kuiper review notes", area: "Career", project: "Kuiper review", status: "To do", assignedTo: "Me", overdue: true, note: "Was due Thursday. Notes are drafted in Notion." },
    { id: "k2", title: "Pay IPVA installment", area: "Finance", status: "To do", assignedTo: "Me", overdue: true, note: "Details hidden on this screen." },
    { id: "k3", title: "Prototype the bar-input grid", area: "Building", project: "DrumChart", status: "To do", assignedTo: "Me", note: "DrumChart · about 30 min." },
    { id: "k4", title: "Ability balance table", area: "Building", project: "Nen Journey", status: "Doing", assignedTo: "Claude", note: "Claude is drafting this for Nen Journey." },
    { id: "k5", title: "Book trains Rome → Florence", area: "Travel", project: "Italy trip", status: "To do", assignedTo: "Me", note: "Italy trip · about 20 min." },
  ];
  const projects: Project[] = [
    { id: "drumchart", name: "DrumChart", area: "Building", status: "Active", nextAction: "Prototype the bar-input grid", line: "Playback fixed. Next: bar-input grid.", brief: "Drum notation editor: write grooves fast, play them back.", lastChange: { who: "Claude Code", at: minsAgo(now, 90) }, openTasks: [{ title: "Prototype the bar-input grid", who: "Me" }, { title: "Write onboarding copy", who: "Me" }, { title: "Export to PDF spike", who: "AI" }] },
    { id: "nen", name: "Nen Journey", area: "Building", status: "Active", nextAction: "Ability balance table", line: "Claude drafting ability balance.", brief: "Hunter × Hunter fan game in Unity.", lastChange: { who: "Claude", at: minsAgo(now, 30) }, openTasks: [{ title: "Ability balance table", who: "AI" }, { title: "Training scene blockout", who: "Me" }] },
    { id: "italy", name: "Italy trip", area: "Travel", status: "Active", nextAction: "Book trains Rome → Florence", line: "Stays added. Trains to book.", brief: "Route, stays and trains.", lastChange: { who: "ChatGPT", at: minsAgo(now, 60 * 48) }, openTasks: [{ title: "Book trains Rome → Florence", who: "Me" }] },
    { id: "lifeos", name: "LifeOS", area: "Building", status: "Active", nextAction: "Ship V1 web app", line: "Live. Reworking the home screen.", brief: "A calm screen on top of Notion.", lastChange: { who: "Claude Code", at: minsAgo(now, 5) }, openTasks: [{ title: "Ship V1 web app", who: "Claude Code" }, { title: "Define the LifeOS API", who: "AI" }] },
    { id: "kuiper", name: "Kuiper review", area: "Career", status: "Active", nextAction: "Send design review notes", line: "Notes drafted. Send them.", brief: "Notes for the satellite design review.", lastChange: { who: "Me", at: minsAgo(now, 60 * 72) }, openTasks: [{ title: "Send design review notes", who: "Me" }] },
  ];
  return {
    syncedAt: now.toISOString(),
    status: "synced",
    source: "sample",
    timeZone: TIME_ZONE,
    headline: "Two overdue. Drums at 10:30.",
    doNext: [
      { id: "k1", title: "Send Kuiper review notes", meta: "Kuiper review · Career", due: addDays(today, -2), overdue: true, pomodoros: 2 },
      { id: "private-Finance", title: "1 Finance task", meta: "Finance · private", due: addDays(today, -1), overdue: true, pomodoros: 1, private: true },
      { id: "k3", title: "Prototype the bar-input grid", meta: "DrumChart · Building", pomodoros: 3 },
    ],
    tomorrow: sampleEvents(addDays(today, 1), "tomorrow"),
    today: { done: 3, open: 3, overdue: 2, focus: tasks.slice(0, 3) },
    tasks,
    events: sampleEvents(today, "today"),
    projects,
    projectCounts: { active: 5, paused: 3 },
    areas: [
      { name: "Building", openTasks: 9 },
      { name: "Music", openTasks: 2 },
      { name: "Finance", openTasks: 2 },
      { name: "Health", openTasks: 1 },
      { name: "Career", openTasks: 3 },
      { name: "Travel", openTasks: 2 },
    ],
    activity: [
      { at: minsAgo(now, 20), who: "Claude", text: "Created a Nen Journey task" },
      { at: minsAgo(now, 40), who: "Me", text: "Finished batch-cooking" },
      { at: minsAgo(now, 65), who: "Claude Code", text: "Fixed DrumChart playback" },
      { at: minsAgo(now, 60 * 26), who: "ChatGPT", text: "Summarized Pike13 teardown" },
      { at: minsAgo(now, 60 * 28), who: "Muse", text: "Added 3 recipes" },
      { at: minsAgo(now, 60 * 72), who: "Claude", text: "Paused the Roblox game" },
    ],
    health: {
      sleep: { value: 7.2, date: today, avg: 6.8 },
      steps: { value: 4210, date: today, avg: 8650, partial: true },
      exercise: { value: 35, date: today, partial: true },
      restingHr: { value: 61, date: today, avg: 63 },
      hrv: { value: 64, date: addDays(today, -1), avg: 59 },
    },
  };
}
