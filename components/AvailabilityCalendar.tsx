import { useEffect, useMemo, useRef, useState } from "react";
import { NativeScrollEvent, NativeSyntheticEvent, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTranslation } from "react-i18next";
import { api } from "../lib/api";
import { daysInRange, daysTouched, monthCells, monthName, monthWindow, rangeBounds, todayYmd, weekdayLabels, yearChoices } from "../lib/calendar";
import { errorMessage } from "../lib/errors";

const GREEN = "#0F3D2E";
const CREAM = "#F4EFE6";
const MUTED = "#6B6458";
const BORDER = "#E6DED1";
const BOOKED = "#E8E2D6";
const PREVIEW = "#1A5C45";
const FIELD = "#F8F5EF";
const YEAR_ROW = 28;
const DAY_GAP = 4;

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
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [yearOpen, setYearOpen] = useState(false);
  const [boardW, setBoardW] = useState(0);
  const yearWheelRef = useRef<ScrollViewInstance>(null);
  const ignoreYearScroll = useRef(false);
  const minYear = now.getFullYear();
  const years = useMemo(() => yearChoices(minYear - 2), [minYear]);
  const today = todayYmd();
  const cells = useMemo(() => monthCells(year, month), [year, month]);
  const weekdays = useMemo(() => weekdayLabels(i18n.language), [i18n.language]);
  const preview = rangeStart ? new Set([rangeStart]) : new Set<string>();
  const cellSize = boardW > 0 ? Math.floor((boardW - DAY_GAP * 6) / 7) : 0;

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

  useEffect(() => {
    if (!yearOpen) return;
    const index = years.indexOf(year);
    if (index < 0) return;
    ignoreYearScroll.current = true;
    requestAnimationFrame(() => {
      yearWheelRef.current?.scrollTo({ y: index * YEAR_ROW, animated: false });
      ignoreYearScroll.current = false;
    });
  }, [yearOpen]);

  function onYearScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    if (ignoreYearScroll.current) return;
    const index = Math.round(event.nativeEvent.contentOffset.y / YEAR_ROW);
    const next = years[index];
    if (next != null && next !== year) setYear(next);
  }

  function shiftMonth(delta: number) {
    setYearOpen(false);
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
    setYearOpen(false);
    if (!rangeStart) {
      setRangeStart(day);
      return;
    }
    const shouldBlock = !blocked.has(rangeStart);
    const previous = blocked;
    const next = applyLocal(rangeStart, day, shouldBlock);
    setRangeStart(null);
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
    <View style={styles.wrap}>
      <View style={styles.picker}>
        <View style={styles.head}>
          <Pressable style={styles.nav} onPress={() => shiftMonth(-1)} accessibilityLabel={t("offer.prevMonth")}>
            <Ionicons name="chevron-back" size={18} color={GREEN} />
          </Pressable>
          <View style={styles.titleWrap}>
            <Text style={styles.title}>{monthName(month, i18n.language)}</Text>
            <Pressable style={styles.yearBtn} onPress={() => setYearOpen((open) => !open)} accessibilityLabel={t("offer.pickYear")}>
              <View style={styles.yearWrap}>
                <Text style={styles.yearText}>{year}</Text>
                {yearOpen ? (
                  <View style={styles.wheelWrap}>
                    <View style={styles.wheelBand} pointerEvents="none" />
                    <ScrollView
                      ref={yearWheelRef}
                      style={styles.wheel}
                      showsVerticalScrollIndicator={false}
                      snapToInterval={YEAR_ROW}
                      decelerationRate="fast"
                      onScroll={onYearScroll}
                      scrollEventThrottle={16}
                      onMomentumScrollEnd={onYearScroll}
                      contentContainerStyle={styles.wheelContent}
                    >
                      {years.map((value) => {
                        const distance = Math.abs(value - year);
                        return (
                          <Pressable
                            key={value}
                            style={styles.wheelYear}
                            onPress={() => {
                              setYear(value);
                              ignoreYearScroll.current = true;
                              yearWheelRef.current?.scrollTo({ y: years.indexOf(value) * YEAR_ROW, animated: true });
                              ignoreYearScroll.current = false;
                            }}
                          >
                            <Text
                              style={[
                                styles.wheelYearText,
                                distance === 0 && styles.wheelYearCurrent,
                                distance === 1 && styles.wheelYearNear,
                              ]}
                            >
                              {value}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  </View>
                ) : null}
              </View>
              <Ionicons name={yearOpen ? "chevron-up" : "chevron-down"} size={11} color="#9A9286" />
            </Pressable>
          </View>
          <Pressable style={styles.nav} onPress={() => shiftMonth(1)} accessibilityLabel={t("offer.nextMonth")}>
            <Ionicons name="chevron-forward" size={18} color={GREEN} />
          </Pressable>
        </View>
      </View>
      <Text style={styles.status}>{rangeStart ? t("offer.availabilityPickEnd") : t("offer.availabilityHint")}</Text>
      <View style={styles.board}>
        <View
          style={styles.boardInner}
          onLayout={(event) => setBoardW(event.nativeEvent.layout.width)}
        >
          {cellSize > 0 ? (
            <>
              <View style={[styles.weekdays, { gap: DAY_GAP }]}>
                {weekdays.map((label, index) => (
                  <Text key={`${label}-${index}`} style={[styles.weekday, { width: cellSize }]} numberOfLines={1}>
                    {label.slice(0, 3)}
                  </Text>
                ))}
              </View>
              <View style={[styles.grid, { gap: DAY_GAP }]}>
                {cells.map((day, index) => {
                  const size = { width: cellSize, height: cellSize };
                  if (!day) return <View key={`empty-${index}`} style={size} />;
                  const isBooked = booked.has(day);
                  const isBlocked = blocked.has(day) && !isBooked;
                  const isPast = day < today;
                  const inPreview = preview.has(day);
                  return (
                    <Pressable
                      key={day}
                      style={[
                        styles.day,
                        size,
                        day === today && styles.today,
                        isBlocked && styles.blocked,
                        isBooked && styles.booked,
                        isPast && styles.past,
                        inPreview && !isBlocked && styles.preview,
                        inPreview && isBlocked && styles.previewBlocked,
                        day === rangeStart && styles.rangeStart,
                      ]}
                      disabled={isPast || isBooked || pending}
                      onPress={() => void pick(day)}
                    >
                      <Text
                        style={[
                          styles.dayText,
                          isBlocked && styles.blockedText,
                          (isBooked || isPast) && styles.mutedText,
                        ]}
                      >
                        {Number(day.slice(-2))}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : (
            <View style={styles.boardPlaceholder} />
          )}
        </View>
      </View>
      <View style={styles.legend}>
        <LegendSwatch color={GREEN} label={t("offer.dayFree")} />
        <LegendSwatch color={CREAM} border={BORDER} label={t("offer.dayBlocked")} />
        <LegendSwatch color={BOOKED} label={t("offer.dayBooked")} />
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

function LegendSwatch({ color, label, border }: { color: string; label: string; border?: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.swatch, { backgroundColor: color, borderColor: border ?? color }]} />
      <Text style={styles.legendLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10, overflow: "visible" },
  picker: { position: "relative", zIndex: 3, overflow: "visible" },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  titleWrap: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  yearWrap: { position: "relative" },
  yearBtn: { flexDirection: "row", alignItems: "center", gap: 4 },
  yearText: { color: GREEN, fontWeight: "800", fontSize: 16 },
  wheelWrap: {
    position: "absolute",
    top: 22,
    left: "50%",
    marginLeft: -24,
    width: 48,
    height: YEAR_ROW * 5,
    backgroundColor: "rgba(255,255,255,0.96)",
    borderRadius: 10,
    overflow: "hidden",
    zIndex: 5,
    elevation: 8,
    shadowColor: GREEN,
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
  },
  wheelBand: {
    position: "absolute",
    left: 2,
    right: 2,
    top: YEAR_ROW * 2,
    height: YEAR_ROW,
    backgroundColor: CREAM,
    borderRadius: 8,
  },
  wheel: { height: YEAR_ROW * 5 },
  wheelContent: { paddingVertical: YEAR_ROW * 2 },
  wheelYear: { height: YEAR_ROW, alignItems: "center", justifyContent: "center" },
  wheelYearText: { color: "#B3AAA0", fontSize: 13, fontWeight: "500" },
  wheelYearNear: { color: MUTED },
  wheelYearCurrent: { color: GREEN, fontSize: 14, fontWeight: "600" },
  nav: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: BORDER,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: FIELD,
  },
  title: { color: GREEN, fontWeight: "800", fontSize: 16, textTransform: "capitalize" },
  status: { color: MUTED, fontSize: 13, lineHeight: 18, fontWeight: "500" },
  board: {
    backgroundColor: FIELD,
    borderRadius: 14,
    padding: 8,
  },
  boardInner: { gap: 6 },
  boardPlaceholder: { height: 240 },
  weekdays: { flexDirection: "row", justifyContent: "center" },
  weekday: { textAlign: "center", color: MUTED, fontWeight: "700", fontSize: 11, textTransform: "capitalize" },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center" },
  day: {
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: GREEN,
    borderWidth: 2,
    borderColor: "transparent",
  },
  today: { borderColor: CREAM },
  blocked: { backgroundColor: CREAM, borderColor: BORDER },
  booked: { backgroundColor: BOOKED },
  past: { opacity: 0.38 },
  preview: { backgroundColor: PREVIEW },
  previewBlocked: { backgroundColor: "#DDD6C8" },
  rangeStart: { borderColor: CREAM },
  dayText: { color: CREAM, fontWeight: "700", fontSize: 13 },
  blockedText: { color: MUTED },
  mutedText: { color: MUTED, textDecorationLine: "line-through" },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  swatch: { width: 12, height: 12, borderRadius: 3, borderWidth: 1 },
  legendLabel: { color: MUTED, fontSize: 12, fontWeight: "600" },
  error: { color: "#A33B2B", fontSize: 13 },
});
