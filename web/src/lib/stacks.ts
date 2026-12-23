import type { RateUnit, Spot } from "./api.ts";
import { rateAmount } from "./pricing.ts";

function normalizePlace(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’ʻʼ`]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function placeKey(spot: Spot) {
  if (spot.locationExact === false) return `spot:${spot.id}`;
  return [spot.address, spot.postalCode, spot.city].map(normalizePlace).join("|");
}

export function stackSpots(spots: Spot[]) {
  const groups = new Map<string, Spot[]>();
  for (const spot of spots) {
    const key = placeKey(spot);
    const group = groups.get(key);
    if (group) group.push(spot);
    else groups.set(key, [spot]);
  }
  return [...groups.values()];
}

export function sortByRate(spots: Spot[], unit: RateUnit) {
  return [...spots].sort((a, b) => {
    const left = rateAmount(a, unit) ?? Number.POSITIVE_INFINITY;
    const right = rateAmount(b, unit) ?? Number.POSITIVE_INFINITY;
    return left - right || a.id - b.id;
  });
}

export function stackCenter(spots: Spot[]) {
  return {
    lat: spots.reduce((sum, spot) => sum + spot.lat, 0) / spots.length,
    lng: spots.reduce((sum, spot) => sum + spot.lng, 0) / spots.length,
  };
}
