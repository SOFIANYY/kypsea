export function pad2(value: number) {
  return String(value).padStart(2, "0");
}

export function ymd(date: Date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function todayYmd() {
  return ymd(new Date());
}

export function parseYmd(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function dayBounds(value: string) {
  return rangeBounds(value, value);
}

export function orderedDays(from: string, to: string) {
  return from <= to ? [from, to] : [to, from];
}

export function rangeBounds(from: string, to: string) {
  const [start, end] = orderedDays(from, to);
  const last = parseYmd(end);
  last.setDate(last.getDate() + 1);
  return { startsAt: parseYmd(start).toISOString(), endsAt: last.toISOString() };
}

export function daysInRange(from: string, to: string) {
  const [start, end] = orderedDays(from, to);
  const last = parseYmd(end);
  last.setDate(last.getDate() + 1);
  return daysTouched(parseYmd(start), last);
}

export function daysTouched(from: string | Date, to: string | Date) {
  const start = new Date(from);
  const end = new Date(to);
  const first = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const last =
    end.getHours() === 0 && end.getMinutes() === 0 && end.getSeconds() === 0 && end.getMilliseconds() === 0
      ? new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1)
      : new Date(end.getFullYear(), end.getMonth(), end.getDate());
  const days: string[] = [];
  for (
    let cursor = first;
    cursor.getTime() <= last.getTime();
    cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1)
  ) {
    days.push(ymd(cursor));
  }
  return days;
}

export function monthCells(year: number, month: number) {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const lastDate = new Date(year, month + 1, 0).getDate();
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let day = 1; day <= lastDate; day += 1) {
    cells.push(ymd(new Date(year, month, day)));
  }
  return cells;
}

export function monthWindow(year: number, month: number) {
  return {
    from: new Date(year, month, 1).toISOString(),
    to: new Date(year, month + 1, 1).toISOString(),
  };
}

export function weekdayLabels(locale: string) {
  const format = new Intl.DateTimeFormat(locale, { weekday: "short" });
  return Array.from({ length: 7 }, (_, index) => format.format(new Date(2026, 9, 12 + index)).replace(/\.$/, ""));
}

export function monthTitle(year: number, month: number, locale: string) {
  const label = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(new Date(year, month, 1));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function monthName(month: number, locale: string) {
  const label = new Intl.DateTimeFormat(locale, { month: "long" }).format(new Date(2026, month, 1));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function yearChoices(fromYear: number, count = 20) {
  return Array.from({ length: count }, (_, index) => fromYear + index);
}
