import type { Rental } from "./api";

export type Phase = "requested" | "awaiting_payment" | "confirmed" | "ongoing" | "ended" | "declined" | "cancelled" | "expired";

const PHASE_ORDER: Phase[] = ["requested", "awaiting_payment", "ongoing", "confirmed", "ended", "declined", "cancelled", "expired"];

export function phaseOf(rental: Rental): Phase {
  if (rental.status === "awaiting_payment") {
    if (rental.payBy && new Date(rental.payBy).getTime() <= Date.now()) return "expired";
    return rental.role === "owner" ? "ongoing" : "awaiting_payment";
  }
  if (rental.status === "expired") return "expired";
  if (rental.status !== "confirmed") return rental.status;
  const now = Date.now();
  if (new Date(rental.endsAt).getTime() <= now) return "ended";
  if (new Date(rental.startsAt).getTime() <= now) return "ongoing";
  return "confirmed";
}

/** Pending first, then ongoing, upcoming (soonest first), then past ones (latest first). */
export function sortRentals(rentals: Rental[]) {
  return [...rentals].sort((a, b) => {
    const byPhase = PHASE_ORDER.indexOf(phaseOf(a)) - PHASE_ORDER.indexOf(phaseOf(b));
    if (byPhase !== 0) return byPhase;
    const diff = new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();
    return phaseOf(a) === "confirmed" || phaseOf(a) === "requested" ? diff : -diff;
  });
}