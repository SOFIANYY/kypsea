import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { Period } from "./api";

export const DEFAULT_DURATION_MS = 60 * 60 * 1000;

export type Place = { latitude: number; longitude: number; label: string };

type SearchContextValue = {
  /** True while the search follows the current time (now → now + 1 h). */
  isNow: boolean;
  /** Fixed period chosen by the user; ignored while `isNow` is true. */
  chosen: Period;
  place: Place | null;
  currentPeriod: () => Period;
  setPeriod: (period: Period) => void;
  resetToNow: () => void;
  setPlace: (place: Place | null) => void;
};

function nowPeriod(): Period {
  const from = new Date();
  return { from, to: new Date(from.getTime() + DEFAULT_DURATION_MS) };
}

const SearchContext = createContext<SearchContextValue | null>(null);

export function SearchProvider({ children }: { children: ReactNode }) {
  const [isNow, setIsNow] = useState(true);
  const [chosen, setChosen] = useState<Period>(nowPeriod);
  const [place, setPlace] = useState<Place | null>(null);

  const currentPeriod = useCallback(() => (isNow ? nowPeriod() : chosen), [isNow, chosen]);

  const value = useMemo<SearchContextValue>(
    () => ({
      isNow,
      chosen,
      place,
      currentPeriod,
      setPeriod: (period) => {
        setChosen(period);
        setIsNow(false);
      },
      resetToNow: () => {
        setChosen(nowPeriod());
        setIsNow(true);
      },
      setPlace,
    }),
    [isNow, chosen, place, currentPeriod]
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
