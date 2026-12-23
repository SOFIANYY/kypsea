import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../lib/api.ts";
import { daysInRange, daysTouched, monthCells, monthName, monthWindow, rangeBounds, todayYmd, weekdayLabels, yearChoices } from "../lib/calendar.ts";
import { errorMessage } from "../lib/errors.ts";

const YEAR_ROW = 28;

type Props = {
  token: string | null;
  spotId: number | null;
  draftDays?: string[];
  onDraftDaysChange?: (days: string[]) => void;
};

export function AvailabilityCalendar({ token, spotId, draftDays = [], onDraftDaysChange }: Props) {
  const { t, i18n } = useTranslation();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [blocked, setBlocked] = useState<Set<string>>(new Set(draftDays));
  const [booked, setBooked] = useState<Set<string>>(new Set());
  const [rangeStart, setRangeStart] = useState<string | null>(null);
  const [hoverDay, setHoverDay] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [yearOpen, setYearOpen] = useState(false);
  const yearPickerRef = useRef<HTMLDivElement>(null);
  const yearWheelRef = useRef<HTMLDivElement>(null);
  const ignoreYearScroll = useRef(false);
  const minYear = now.getFullYear();
  const years = useMemo(() => yearChoices(minYear - 2), [minYear]);
  const today = todayYmd();
  const cells = useMemo(() => monthCells(year, month), [year, month]);
  const weekdays = useMemo(() => weekdayLabels(i18n.language), [i18n.language]);
  const preview = rangeStart && hoverDay ? new Set(daysInRange(rangeStart, hoverDay)) : rangeStart ? new Set([rangeStart]) : new Set<string>();

  useEffect(() => {
    if (!spotId) {
      setBlocked(new Set(draftDays));
      setBooked(new Set());
    }
  }, [draftDays, spotId]);

  useEffect(() => {
    if (!token || !spotId) return;
    let cancelled = false;
    api
      .spotCalendar(token, spotId, monthWindow(year, month))
      .then((result) => {
        if (cancelled) return;
        setBlocked(new Set(result.blocks.flatMap((block) => daysTouched(block.startsAt, block.endsAt))));
        setBooked(new Set(result.bookings.flatMap((booking) => daysTouched(booking.startsAt, booking.endsAt))));
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err, t));
      });
    return () => {
      cancelled = true;
    };
  }, [month, spotId, t, token, year]);

  function scrollYearIntoView(value: number, smooth = false) {
    const index = years.indexOf(value);
    if (index < 0 || !yearWheelRef.current) return;
    ignoreYearScroll.current = true;
    yearWheelRef.current.scrollTo({ top: index * YEAR_ROW, behavior: smooth ? "smooth" : "auto" });
    requestAnimationFrame(() => {
      ignoreYearScroll.current = false;
    });
  }

  useEffect(() => {
    if (!yearOpen) return;
    const frame = requestAnimationFrame(() => scrollYearIntoView(year));
    function onPointerDown(event: PointerEvent) {
      if (!yearPickerRef.current?.contains(event.target as Node)) setYearOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [yearOpen]);

  function shiftMonth(delta: number) {
    const next = new Date(year, month + delta, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth());
  }

  function applyLocal(from: string, to: string, shouldBlock: boolean) {
    const next = new Set(blocked);
    for (const day of daysInRange(from, to)) {
      if (booked.has(day) || day < today) continue;
      if (shouldBlock) next.add(day);
      else next.delete(day);
    }
    setBlocked(next);
    return next;
  }

  async function pick(day: string) {
    if (day < today || booked.has(day) || pending) return;
    if (!rangeStart) {
      setRangeStart(day);
      setHoverDay(day);
      return;
    }
    const shouldBlock = !blocked.has(rangeStart);
    const previous = blocked;
    const next = applyLocal(rangeStart, day, shouldBlock);
    setRangeStart(null);
    setHoverDay(null);
    if (!spotId) {
      onDraftDaysChange?.([...next].sort());
      return;
    }
    if (!token) return;
    setPending(true);
    try {
      await api.toggleSpotBlock(token, spotId, { ...rangeBounds(rangeStart, day), blocked: shouldBlock });
      setError(null);
    } catch (err) {
      setBlocked(previous);
      setError(errorMessage(err, t));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="avail-cal">
      <div className="avail-cal-picker" ref={yearPickerRef}>
        <div className="avail-cal-head">
          <button type="button" className="avail-cal-nav" onClick={() => shiftMonth(-1)} aria-label={t("offer.prevMonth")}>
            ←
          </button>
          <div className="avail-cal-title">
            <strong>{monthName(month, i18n.language)}</strong>
            <span className="avail-cal-year-cluster">
              <span className="avail-cal-year-wrap">
                <button
                  type="button"
                  className="avail-cal-year"
                  aria-expanded={yearOpen}
                  aria-label={t("offer.pickYear")}
                  onClick={() => setYearOpen((open) => !open)}
                >
                  {year}
                </button>
                {yearOpen ? (
                  <div className="avail-cal-wheel-wrap">
                    <div className="avail-cal-wheel-band" />
                    <div
                      className="avail-cal-wheel"
                      ref={yearWheelRef}
                      role="listbox"
                      aria-label={t("offer.pickYear")}
                      onScroll={() => {
                        if (ignoreYearScroll.current || !yearWheelRef.current) return;
                        const index = Math.round(yearWheelRef.current.scrollTop / YEAR_ROW);
                        const next = years[index];
                        if (next != null && next !== year) setYear(next);
                      }}
                    >
                      {years.map((value) => {
                        const distance = Math.abs(value - year);
                        return (
                          <button
                            key={value}
                            type="button"
                            role="option"
                            aria-selected={value === year}
                            className={["avail-cal-wheel-year", distance === 0 ? "current" : "", distance === 1 ? "near" : "", distance >= 2 ? "far" : ""]
                              .filter(Boolean)
                              .join(" ")}
                            onClick={() => {
                              setYear(value);
                              scrollYearIntoView(value, true);
                            }}
                          >
                            {value}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </span>
              <button
                type="button"
                className={yearOpen ? "avail-cal-caret open" : "avail-cal-caret"}
                tabIndex={-1}
                aria-hidden
                onClick={() => setYearOpen((open) => !open)}
              />
            </span>
          </div>
          <button type="button" className="avail-cal-nav" onClick={() => shiftMonth(1)} aria-label={t("offer.nextMonth")}>
            →
          </button>
        </div>
      </div>
      <p className="avail-cal-status">{rangeStart ? t("offer.availabilityPickEnd") : t("offer.availabilityHint")}</p>
      <div className="avail-cal-weekdays">
        {weekdays.map((label, index) => (
          <span key={`${label}-${index}`}>{label}</span>
        ))}
      </div>
      <div className="avail-cal-grid">
        {cells.map((day, index) => {
          if (!day) return <span key={`empty-${index}`} />;
          const isBooked = booked.has(day);
          const isBlocked = blocked.has(day) && !isBooked;
          const isPast = day < today;
          const inPreview = preview.has(day);
          const classes = [
            "avail-cal-day",
            day === today ? "today" : "",
            isBooked ? "booked" : "",
            isBlocked ? "blocked" : "",
            isPast ? "past" : "",
            inPreview ? "preview" : "",
            day === rangeStart ? "range-start" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <button
              key={day}
              type="button"
              className={classes}
              disabled={isPast || isBooked || pending}
              onMouseEnter={() => {
                if (rangeStart && day >= today && !isBooked) setHoverDay(day);
              }}
              onClick={() => void pick(day)}
            >
              {Number(day.slice(-2))}
            </button>
          );
        })}
      </div>
      <div className="avail-cal-legend">
        <span>
          <i className="avail-cal-swatch free" />
          {t("offer.dayFree")}
        </span>
        <span>
          <i className="avail-cal-swatch blocked" />
          {t("offer.dayBlocked")}
        </span>
        <span>
          <i className="avail-cal-swatch booked" />
          {t("offer.dayBooked")}
        </span>
      </div>
      {error ? <p className="avail-cal-error">{error}</p> : null}
    </div>
  );
}
