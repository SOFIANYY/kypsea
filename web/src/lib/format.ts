import { formatLocale } from "./i18n.ts";

export function spotPlace(
  spot: { locationExact?: boolean; address: string; postalCode: string; city: string },
  approximate: string,
) {
  if (spot.locationExact === false) return spot.city ? `${spot.city} · ${approximate}` : approximate;
  return [spot.address, spot.postalCode, spot.city].filter(Boolean).join(" ");
}

export function formatPrice(value: number, currency = "EUR") {
  return new Intl.NumberFormat(formatLocale, {
    style: "currency",
    currency,
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatNumber(value: number, maximumFractionDigits = 2) {
  return new Intl.NumberFormat(formatLocale, { maximumFractionDigits }).format(value);
}

export function formatTime(isoDate: string) {
  return new Intl.DateTimeFormat(formatLocale, { hour: "numeric", minute: "2-digit" }).format(new Date(isoDate));
}

export function formatDate(isoDate: string) {
  return new Intl.DateTimeFormat(formatLocale, { day: "numeric", month: "short", year: "numeric" }).format(
    new Date(isoDate),
  );
}

export function formatMonthYear(isoDate: string) {
  return new Intl.DateTimeFormat(formatLocale, { month: "long", year: "numeric" }).format(new Date(isoDate));
}

export function formatDayLabel(date: Date) {
  return new Intl.DateTimeFormat(formatLocale, { weekday: "short", day: "numeric", month: "short" }).format(date);
}

export function formatHour(date: Date) {
  return new Intl.DateTimeFormat(formatLocale, { hour: "numeric", minute: "2-digit" }).format(date);
}

export function formatRange(startIso: string, endIso: string) {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const sameDay = start.toDateString() === end.toDateString();
  const startText = `${formatDayLabel(start)} ${formatHour(start)}`;
  const endText = sameDay ? formatHour(end) : `${formatDayLabel(end)} ${formatHour(end)}`;
  return `${startText} → ${endText}`;
}

export function toLocalInput(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
