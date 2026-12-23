import type { TFunction } from "i18next";
import type { ChatMessage } from "./api.ts";
import { formatHour } from "./format.ts";
import { formatLocale } from "./i18n.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(date: Date) {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy.getTime();
}

function daysAgo(date: Date) {
  return Math.round((startOfDay(new Date()) - startOfDay(date)) / DAY_MS);
}

export function isSameDay(a: string, b: string) {
  return startOfDay(new Date(a)) === startOfDay(new Date(b));
}

export function formatListTime(isoDate: string, t: TFunction) {
  const date = new Date(isoDate);
  const days = daysAgo(date);
  if (days <= 0) return formatHour(date);
  if (days === 1) return t("dates.yesterday");
  if (days < 7) return new Intl.DateTimeFormat(formatLocale, { weekday: "long" }).format(date);
  return new Intl.DateTimeFormat(formatLocale, { day: "2-digit", month: "2-digit", year: "2-digit" }).format(date);
}

export function formatDaySeparator(isoDate: string, t: TFunction) {
  const date = new Date(isoDate);
  const days = daysAgo(date);
  if (days <= 0) return t("dates.today");
  if (days === 1) return t("dates.yesterday");
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat(formatLocale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(date);
}

export function firstName(name: string) {
  return name.trim().split(/\s+/)[0] ?? name;
}

type EventMessage = Pick<ChatMessage, "senderId" | "rentalStatus">;

export function isImageMime(mime: string) {
  return mime.startsWith("image/");
}

export function messagePreviewText(
  message: Pick<ChatMessage, "body" | "attachments">,
  t: TFunction,
) {
  if (message.body) return message.body;
  const attachments = message.attachments ?? [];
  if (attachments.length === 0) return "";
  if (attachments.every((item) => isImageMime(item.mimeType))) {
    return attachments.length === 1 ? t("chats.photo") : t("chats.photos", { count: attachments.length });
  }
  if (attachments.length === 1) return attachments[0].name || t("chats.file");
  return t("chats.files", { count: attachments.length });
}

export function rentalEventText(message: EventMessage, userId: number | undefined, otherName: string, t: TFunction) {
  const status = message.rentalStatus ?? "requested";
  return message.senderId === userId
    ? t(`rentalEvent.mine.${status}`)
    : t(`rentalEvent.other.${status}`, { name: firstName(otherName) });
}
