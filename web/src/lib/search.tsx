import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Period } from "./api.ts";

export const DEFAULT_DURATION_MS = 60 * 60 * 1000;

export type Place = { latitude: number; longitude: number; label: string };

type SearchContextValue = {
  isNow: boolean;
  chosen: Period;
  place: Place | null;
  currentPeriod: () => Period;
  setPeriod: (period: Period) => void;
  resetToNow: () => void;
  setPlace: (place: Place | null) => void;
};

function startOfMinute(date = new Date()) {
  const next = new Date(date);
  next.setSeconds(0, 0);
  return next;
}

function nowPeriod(): Period {
  const from = new Date();
  return { from, to: new Date(from.getTime() + DEFAULT_DURATION_MS) };
}

function clampPeriod(period: Period): Period {
  const earliest = startOfMinute();
  const from = period.from.getTime() < earliest.getTime() ? earliest : period.from;
  const to = period.to.getTime() <= from.getTime() ? new Date(from.getTime() + DEFAULT_DURATION_MS) : period.to;
  return { from, to };
}

const SearchContext = createContext<SearchContextValue | null>(null);

export function SearchProvider({ children }: { children: ReactNode }) {
  const [isNow, setIsNow] = useState(true);
  const [chosen, setChosen] = useState<Period>(nowPeriod);
  const [place, setPlace] = useState<Place | null>(null);

  const currentPeriod = useCallback(() => (isNow ? nowPeriod() : chosen), [isNow, chosen]);

  useEffect(() => {
    if (isNow) return;
    const next = clampPeriod(chosen);
    if (next.from.getTime() === chosen.from.getTime() && next.to.getTime() === chosen.to.getTime()) return;
    setChosen(next);
  }, [isNow, chosen]);

  const value = useMemo<SearchContextValue>(
    () => ({
      isNow,
      chosen,
      place,
      currentPeriod,
      setPeriod: (period) => {
        setChosen(clampPeriod(period));
        setIsNow(false);
      },
      resetToNow: () => {
        setChosen(nowPeriod());
        setIsNow(true);
      },
      setPlace,
    }),
    [isNow, chosen, place, currentPeriod],
  );

  return <SearchContext.Provider value={value}>{children}</SearchContext.Provider>;
}

export function useSearch() {
  const ctx = useContext(SearchContext);
  if (!ctx) {
    throw new Error("useSearch must be used inside SearchProvider");
  }
  return ctx;
}
