import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { monthCells, monthTitle, orderedDays, parseYmd, todayYmd, weekdayLabels, ymd } from "../lib/calendar.ts";
import { formatDayLabel } from "../lib/format.ts";

type Props = {
  isNow: boolean;
  from: Date;
  to: Date;
  onChange: (period: { from: Date; to: Date }) => void;
};

function dayPeriod(startDay: string, endDay: string) {
  const [start, end] = orderedDays(startDay, endDay);
  const from = parseYmd(start);
  const now = new Date();
  if (ymd(now) === start) from.setTime(now.getTime());
  const to = parseYmd(end);
  to.setHours(23, 59, 0, 0);
  return { from, to };
}

export function PeriodCalendar({ isNow, from, to, onChange }: Props) {
  const { t, i18n } = useTranslation();
  const today = todayYmd();
  const [year, setYear] = useState(from.getFullYear());
  const [month, setMonth] = useState(from.getMonth());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [hoverDay, setHoverDay] = useState<string | null>(null);

  useEffect(() => {
    if (!isNow) return;
    setAnchor(null);
    setHoverDay(null);
    const now = new Date();
    setYear(now.getFullYear());
    setMonth(now.getMonth());
  }, [isNow]);

  const cells = useMemo(() => monthCells(year, month), [year, month]);
  const weekdays = useMemo(() => weekdayLabels(i18n.language), [i18n.language]);
  const committedStart = ymd(from);
  const committedEnd = ymd(to);
  const preview = anchor ? orderedDays(anchor, hoverDay && hoverDay >= today ? hoverDay : anchor) : null;
  const rangeStart = preview ? preview[0] : committedStart;
  const rangeEnd = preview ? preview[1] : committedEnd;
  const now = new Date();
  const atCurrentMonth = year === now.getFullYear() && month === now.getMonth();

  function shiftMonth(delta: number) {
    const next = new Date(year, month + delta, 1);
    const min = new Date(now.getFullYear(), now.getMonth(), 1);
    if (next < min) return;
    setYear(next.getFullYear());
    setMonth(next.getMonth());
  }

  function pick(day: string) {
    if (day < today) return;
    if (!anchor) {
      setAnchor(day);
      onChange(dayPeriod(day, day));
      return;
    }
    setAnchor(null);
    setHoverDay(null);
    onChange(dayPeriod(anchor, day));
  }

  return (
    <div className="period-cal">
      <div className="period-cal-head">
        <button type="button" className="period-cal-nav" onClick={() => shiftMonth(-1)} disabled={atCurrentMonth} aria-label={t("offer.prevMonth")}>
          ←
        </button>
        <strong>{monthTitle(year, month, i18n.language)}</strong>
        <button type="button" className="period-cal-nav" onClick={() => shiftMonth(1)} aria-label={t("offer.nextMonth")}>
          →
        </button>
      </div>
      <p className="period-cal-hint">{anchor ? t("dates.pickEnd") : t("dates.pickRange")}</p>
      <div className="period-cal-weekdays">
        {weekdays.map((label, index) => (
          <span key={`${label}-${index}`}>{label}</span>
        ))}
      </div>
      <div
        className="period-cal-grid"
        onMouseLeave={() => setHoverDay(null)}
      >
        {cells.map((day, index) => {
          if (!day) return <span key={`empty-${index}`} />;
          const isPast = day < today;
          const inRange = day >= rangeStart && day <= rangeEnd;
          const isStart = day === rangeStart;
          const isEnd = day === rangeEnd;
          const classes = [
            "period-cal-day",
            day === today ? "today" : "",
            isPast ? "past" : "",
            inRange ? "in-range" : "",
            isStart ? "is-start" : "",
            isEnd ? "is-end" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <button
              key={day}
              type="button"
              className={classes}
              disabled={isPast}
              aria-label={formatDayLabel(parseYmd(day))}
              onMouseEnter={() => {
                if (anchor && day >= today) setHoverDay(day);
              }}
              onClick={() => pick(day)}
            >
              {Number(day.slice(-2))}
            </button>
          );
        })}
      </div>
    </div>
  );
}
