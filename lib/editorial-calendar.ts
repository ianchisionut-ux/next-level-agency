export type CalendarViewMode = "month" | "week" | "day";

export function isCalendarViewMode(value: unknown): value is CalendarViewMode {
  return value === "month" || value === "week" || value === "day";
}

export function editorialCalendarHref(view: CalendarViewMode, date?: string) {
  const params = new URLSearchParams({ calendar: view });
  if (date) params.set("date", date);
  return `/dashboard?${params}`;
}

export function calendarDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function parseCalendarDate(value: string | string[] | undefined) {
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return;
  const date = new Date(`${value}T00:00:00`);
  if (Number.isFinite(date.getTime()) && calendarDateKey(date) === value) return date;
}

export function startOfCalendarWeek(date: Date) {
  const start = new Date(date);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  start.setHours(0, 0, 0, 0);
  return start;
}

export function editorialCalendarRange(view: CalendarViewMode, anchor: Date) {
  if (view === "month") {
    // Include the adjacent dates shown by the first and last week of the month.
    const start = new Date(anchor.getFullYear(), anchor.getMonth(), 1 - 7);
    const end = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 7);
    return { start, end };
  }

  const start = view === "week" ? startOfCalendarWeek(anchor) : new Date(anchor);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + (view === "week" ? 7 : 1));
  return { start, end };
}
