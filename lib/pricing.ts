import type { TFunction } from "i18next";
import type { RateUnit } from "./api";
import { formatPrice } from "./format";

type Priced = { pricePerHour: number | null; pricePerDay: number | null; currency: string };

/** Map price: the owner's rate plus the 10% service fee the renter pays. */
function renterPrice(amount: number) {
  return Math.round(amount * 1.1 * 100) / 100;
}

/** Daily rate the renter sees: the owner's day price, or 24 × the hourly rate. */
export function effectiveDaily(item: Priced) {
  if (item.pricePerDay !== null) return item.pricePerDay;
  if (item.pricePerHour !== null) return item.pricePerHour * 24;
  return null;
}

export function visibleForRate(item: Priced, unit: RateUnit) {
  return unit === "hour" ? item.pricePerHour !== null : effectiveDaily(item) !== null;
}

export function priceLabels(item: Priced, t: TFunction) {
  const labels: string[] = [];
  if (item.pricePerHour !== null) {
    labels.push(t("price.perHour", { price: formatPrice(renterPrice(item.pricePerHour), item.currency) }));
  }
  const daily = effectiveDaily(item);
  if (daily !== null) {
    labels.push(t("price.perDay", { price: formatPrice(renterPrice(daily), item.currency) }));
  }
  return labels;
}

export function rateAmount(item: Priced, unit: RateUnit) {
  if (unit === "hour") return item.pricePerHour;
  return effectiveDaily(item);
}

export function mapPriceLabel(item: Priced, unit: RateUnit, t: TFunction) {
  if (unit === "hour" && item.pricePerHour !== null) {
    return t("price.perHour", { price: formatPrice(renterPrice(item.pricePerHour), item.currency) });
  }
  const daily = effectiveDaily(item);
  if (daily !== null) {
    return t("price.perDay", { price: formatPrice(renterPrice(daily), item.currency) });
  }
  return "";
}
