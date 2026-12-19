// Small timezone helpers. The server runs in UTC on Vercel, so "today" is
// always computed in the user's zone (LIFEOS_TZ, default America/Sao_Paulo).

export const TIME_ZONE = process.env.LIFEOS_TZ || "America/Sao_Paulo";

/** YYYY-MM-DD for `date` in `tz`. */
export function ymdIn(date: Date, tz = TIME_ZONE): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Offset like "-03:00" for `tz` at `date`. */
export function offsetIn(date: Date, tz = TIME_ZONE): string {
  const part = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" })
    .formatToParts(date)
    .find((p) => p.type === "timeZoneName")?.value;
  const m = part?.match(/GMT([+-]\d{2}):?(\d{2})?/);
  return m ? `${m[1]}:${m[2] ?? "00"}` : "+00:00";
}

/** ISO datetime for a local wall-clock hour (may be fractional) on `ymd` in `tz`. */
export function zonedISO(ymd: string, hour: number, tz = TIME_ZONE): string {
  const h = Math.floor(hour);
  const m = Math.round((hour - h) * 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  const probe = new Date(`${ymd}T12:00:00Z`);
  return `${ymd}T${pad(h)}:${pad(m)}:00${offsetIn(probe, tz)}`;
}

export function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Start/end instants of a local day in `tz`, as ISO strings. */
export function dayBounds(ymd: string, tz = TIME_ZONE): { start: string; end: string } {
  return { start: zonedISO(ymd, 0, tz), end: zonedISO(addDays(ymd, 1), 0, tz) };
}
