import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Avatar } from "../components/Avatar.tsx";
import { CreateSpotDialog } from "../components/CreateSpotDialog.tsx";
import { PeriodCalendar } from "../components/PeriodCalendar.tsx";
import { api, type MapBounds, type PlaceSuggestion, type RateUnit, type Spot } from "../lib/api.ts";
import { useAuth } from "../lib/auth.tsx";
import { errorMessage } from "../lib/errors.ts";
import { formatDayLabel, formatHour, formatNumber, spotPlace } from "../lib/format.ts";
import { showPricesAtZoom } from "../lib/mapZoom.ts";
import { mapPriceLabel, priceLabels, visibleForRate } from "../lib/pricing.ts";
import { useSearch } from "../lib/search.tsx";
import { sortByRate, stackCenter, stackSpots } from "../lib/stacks.ts";

const PARIS = { lat: 48.8566, lng: 2.3522 };

function spotTags(spot: Spot, t: TFunction) {
  const tags = [t(`spotType.${spot.spotType}`)];
  if (spot.isCovered) tags.push(t("spotTags.covered"));
  if (spot.hasEvCharging) tags.push(t("spotTags.evCharging"));
  if (spot.maxHeightM) tags.push(t("spotTags.maxHeight", { height: formatNumber(spot.maxHeightM) }));
  return tags;
}

function shortDay(date: Date, t: TFunction) {
  const today = new Date();
  const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);
  if (date.toDateString() === today.toDateString()) return t("dates.today");
  if (date.toDateString() === tomorrow.toDateString()) return t("dates.tomorrow");
  return formatDayLabel(date);
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function priceIcon(html: string, active: boolean) {
  const probe = document.createElement("div");
  probe.className = "price-pin-inner";
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  probe.innerHTML = html;
  document.body.appendChild(probe);
  const width = Math.ceil(probe.getBoundingClientRect().width);
  const height = Math.ceil(probe.getBoundingClientRect().height);
  probe.remove();
  return L.divIcon({
    className: `price-pin${active ? " is-active" : ""}`,
    html: `<div class="price-pin-inner">${html}</div>`,
    iconSize: [width, height],
    iconAnchor: [Math.round(width / 2), height],
  });
}

function stackKey(stack: Spot[]) {
  return stack.map((spot) => spot.id).join("-");
}

function stackCover(stack: Spot[]) {
  return stack.find((spot) => spot.photos[0])?.photos[0] ?? null;
}

function boundsOf(map: L.Map): MapBounds {
  const box = map.getBounds();
  return {
    minLat: box.getSouth(),
    maxLat: box.getNorth(),
    minLng: box.getWest(),
    maxLng: box.getEast(),
  };
}

export function MapPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { user, token } = useAuth();
  const search = useSearch();
  const [spots, setSpots] = useState<Spot[]>([]);
  const [pricesVisible, setPricesVisible] = useState(true);
  const [rateUnit, setRateUnit] = useState<RateUnit>("hour");
  const [pickedStack, setPickedStack] = useState<Spot[]>([]);
  const [selected, setSelected] = useState<Spot | null>(null);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"book" | "chat" | null>(null);
  const [canLocate, setCanLocate] = useState(true);
  const [query, setQuery] = useState(search.place?.label ?? "");
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [photoIndex, setPhotoIndex] = useState<number | null>(null);
  const [whenOpen, setWhenOpen] = useState(false);
  const [placeOpen, setPlaceOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<L.LayerGroup | null>(null);
  const mapEl = useRef<HTMLDivElement | null>(null);
  const period = search.currentPeriod();

  const loadSpots = useCallback(
    async (bounds: MapBounds, zoom: number) => {
      const show = showPricesAtZoom(zoom);
      setPricesVisible(show);
      if (!show) {
        setSpots([]);
        setPickedStack([]);
        setSelected(null);
        setPhotoIndex(null);
        return;
      }
      try {
        setError(null);
        const result = await api.spots(bounds, search.currentPeriod());
        setSpots(result.spots);
      } catch (err) {
        setError(errorMessage(err, t));
      }
    },
    [search, t],
  );

  const loadSpotsRef = useRef(loadSpots);
  loadSpotsRef.current = loadSpots;

  useEffect(() => {
    if (!mapEl.current || mapRef.current) return;
    const map = L.map(mapEl.current, { zoomControl: false }).setView([PARIS.lat, PARIS.lng], 13);
    L.control.zoom({ position: "bottomleft" }).addTo(map);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
      updateWhenZooming: false,
      updateWhenIdle: true,
    }).addTo(map);
    markersRef.current = L.layerGroup().addTo(map);
    map.on("moveend", () => {
      void loadSpotsRef.current(boundsOf(map), map.getZoom());
    });
    mapRef.current = map;
    const onResize = () => map.invalidateSize();
    window.addEventListener("resize", onResize);
    requestAnimationFrame(onResize);
    void loadSpotsRef.current(boundsOf(map), map.getZoom());
    return () => {
      window.removeEventListener("resize", onResize);
      map.remove();
      mapRef.current = null;
      markersRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !search.place) return;
    map.flyTo([search.place.latitude, search.place.longitude], 14);
  }, [search.place]);

  useEffect(() => {
    if (!navigator.permissions?.query) return;
    let current: PermissionStatus | null = null;
    let cancelled = false;
    navigator.permissions
      .query({ name: "geolocation" })
      .then((status) => {
        current = status;
        const apply = () => {
          if (!cancelled) setCanLocate(status.state !== "denied");
        };
        apply();
        status.onchange = apply;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (current) current.onchange = null;
    };
  }, []);

  function recenter() {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        mapRef.current?.flyTo([position.coords.latitude, position.coords.longitude], 15);
      },
      () => setCanLocate(false),
    );
  }

  useEffect(() => {
    const map = mapRef.current;
    if (map) void loadSpots(boundsOf(map), map.getZoom());
  }, [search.isNow, search.chosen, loadSpots]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2 || trimmed === search.place?.label) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(() => {
      api
        .places(trimmed, i18n.language)
        .then((result) => setSuggestions(result.places))
        .catch(() => setSuggestions([]));
    }, 280);
    return () => clearTimeout(timer);
  }, [query, i18n.language]);

  const visibleSpots = spots.filter((spot) => visibleForRate(spot, rateUnit));
  const stacks = useMemo(
    () => stackSpots(visibleSpots).map((group) => sortByRate(group, rateUnit)),
    [visibleSpots, rateUnit],
  );
  const selectedVisible = selected && visibleForRate(selected, rateUnit) ? selected : null;
  const activeStack = pickedStack.length
    ? (stacks.find((group) => group.some((spot) => pickedStack.some((item) => item.id === spot.id))) ?? [])
    : [];
  const selectedPrices = selectedVisible ? priceLabels(selectedVisible, t) : [];

  useEffect(() => {
    const group = markersRef.current;
    if (!group) return;
    group.clearLayers();
    if (!pricesVisible) return;
    for (const stack of stacks) {
      const cheapest = stack[0];
      if (!cheapest) continue;
      const center = stackCenter(stack);
      const shown = selectedVisible && stack.some((spot) => spot.id === selectedVisible.id) ? selectedVisible : cheapest;
      const active = activeStack.some((spot) => stack.some((item) => item.id === spot.id));
      const label = escapeHtml(mapPriceLabel(shown, rateUnit, t));
      const icon = priceIcon(label, active);
      L.marker([center.lat, center.lng], { icon, bubblingMouseEvents: false })
        .on("click", (event) => {
          L.DomEvent.stopPropagation(event);
          setPhotoIndex(null);
          setPickedStack(stack);
          setSelected(shown);
        })
        .addTo(group);
    }
  }, [pricesVisible, stacks, activeStack, selectedVisible, rateUnit, t]);

  function pickSpot(stack: Spot[], spot: Spot) {
    setPhotoIndex(null);
    setPickedStack(stack);
    setSelected(spot);
    mapRef.current?.flyTo([stackCenter(stack).lat, stackCenter(stack).lng], Math.max(mapRef.current.getZoom(), 15));
  }

  function toggleStack(stack: Spot[]) {
    const key = stackKey(stack);
    setExpandedKey((current) => (current === key ? null : key));
  }

  function closeSheet() {
    setPickedStack([]);
    setSelected(null);
    setPhotoIndex(null);
  }

  async function withSpot(kind: "book" | "chat", run: (authToken: string, spot: Spot) => Promise<string>) {
    if (!selectedVisible) return;
    if (!token) {
      navigate("/login");
      return;
    }
    setBusy(kind);
    setError(null);
    try {
      navigate(await run(token, selectedVisible));
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(null);
    }
  }

  function chatPath(conversationId: number, spot: Spot, tagSpot: boolean) {
    const params = new URLSearchParams({ title: spot.ownerName });
    if (tagSpot) {
      params.set("spotId", String(spot.id));
      params.set("spotTitle", spot.title);
    }
    return `/messages/${conversationId}?${params}`;
  }

  const coversFullDays =
    period.from.getHours() === 0 &&
    period.from.getMinutes() === 0 &&
    period.to.getHours() === 23 &&
    period.to.getMinutes() === 59;
  const hours = coversFullDays ? "" : `${formatHour(period.from)} → ${formatHour(period.to)}`;
  const periodText = search.isNow
    ? { main: t("dates.now"), sub: `→ ${formatHour(period.to)}` }
    : period.from.toDateString() === period.to.toDateString()
      ? { main: shortDay(period.from, t), sub: hours }
      : {
          main: `${shortDay(period.from, t)} → ${shortDay(period.to, t)}`,
          sub: hours,
        };

  return (
    <div className="map-page">
      <div className="search-bar">
        <div className="place-search">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setPlaceOpen(true)}
            onBlur={() => window.setTimeout(() => setPlaceOpen(false), 120)}
            placeholder={t("search.placePlaceholder")}
            aria-label={t("search.where")}
          />
          {placeOpen && suggestions.length > 0 ? (
            <ul className="suggestions">
              {suggestions.map((place) => (
                <li key={place.id}>
                  <button
                    type="button"
                    onClick={() => {
                      search.setPlace({ latitude: place.latitude, longitude: place.longitude, label: place.label });
                      setQuery(place.label);
                      setSuggestions([]);
                    }}
                  >
                    <strong>{place.label}</strong>
                    <span>{place.sublabel}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <button
          type="button"
          className="btn search-add-spot"
          onClick={() => {
            if (!token) {
              navigate("/login");
              return;
            }
            setCreateOpen(true);
          }}
        >
          {t("map.addSpot")}
        </button>
      </div>

      <CreateSpotDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => {
          const map = mapRef.current;
          if (map) void loadSpots(boundsOf(map), map.getZoom());
        }}
      />

      <div className="split">
        <aside className="spot-list">
          {error ? <p className="error">{error}</p> : null}
          {!pricesVisible ? <p className="muted">{t("map.zoomForPrices")}</p> : null}
          {pricesVisible && visibleSpots.length === 0 ? <p className="muted">{t("bookings.noSpots")}</p> : null}
          {pricesVisible && stacks.map((stack) => {
            const cheapest = stack[0];
            if (!cheapest) return null;
            const key = stackKey(stack);
            const expanded = expandedKey === key;
            const active = activeStack.some((spot) => stack.some((item) => item.id === spot.id));
            const cover = stackCover(stack);
            const extras = stack.length - 1;
            return (
              <div key={key} className={`spot-group${active ? " is-current" : ""}${expanded ? " is-open" : ""}`}>
                <div className="spot-group-head">
                  <button
                    type="button"
                    className={`spot-card${selectedVisible?.id === cheapest.id ? " is-active" : ""}`}
                    onClick={() => pickSpot(stack, cheapest)}
                  >
                    {cover ? <img src={cover.url} alt="" /> : null}
                    <div className="spot-card-body">
                      <strong>{cheapest.title}</strong>
                      <p>{priceLabels(cheapest, t).join(" · ")}</p>
                      <p className="muted">{spotPlace(cheapest, t("spot.approximate"))}</p>
                      {extras > 0 ? <p className="spot-group-count">{t("map.moreSpots", { count: extras })}</p> : null}
                    </div>
                  </button>
                  {extras > 0 ? (
                    <button
                      type="button"
                      className={`spot-expand${expanded ? " is-open" : ""}`}
                      aria-expanded={expanded}
                      aria-label={t("map.toggleStack")}
                      onClick={() => toggleStack(stack)}
                    >
                      ▾
                    </button>
                  ) : null}
                </div>
                {expanded
                  ? stack.slice(1).map((spot) => (
                      <button
                        key={spot.id}
                        type="button"
                        className={`spot-card spot-sibling${selectedVisible?.id === spot.id ? " is-active" : ""}`}
                        onClick={() => pickSpot(stack, spot)}
                      >
                        {spot.photos[0] ? <img src={spot.photos[0].url} alt="" /> : null}
                        <div className="spot-card-body">
                          <strong>{spot.title}</strong>
                          <p>{priceLabels(spot, t).join(" · ")}</p>
                        </div>
                      </button>
                    ))
                  : null}
              </div>
            );
          })}
        </aside>

        <div className="map-pane">
          <div ref={mapEl} className="leaflet-host" />
          <div className={whenOpen ? "map-when is-open" : "map-when"}>
            <button
              type="button"
              className={search.isNow ? "map-when-now active" : "map-when-now"}
              onClick={() => setWhenOpen((open) => !open)}
            >
              <strong>{periodText.main}</strong>
              {periodText.sub ? <span>{periodText.sub}</span> : null}
            </button>
            {whenOpen ? (
              <div className="map-when-edit">
                <button type="button" className={search.isNow ? "chip-mini active" : "chip-mini"} onClick={() => search.resetToNow()}>
                  {t("dates.nowOneHour")}
                </button>
                <PeriodCalendar
                  isNow={search.isNow}
                  from={search.isNow ? period.from : search.chosen.from}
                  to={search.isNow ? period.to : search.chosen.to}
                  onChange={(next) => search.setPeriod(next)}
                />
              </div>
            ) : null}
          </div>
          {canLocate ? (
            <button type="button" className="map-locate" onClick={recenter} aria-label={t("map.locate")}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" strokeWidth="2" />
                <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M12 2.5v3.2M12 18.3v3.2M2.5 12h3.2M18.3 12h3.2" />
                <circle cx="12" cy="12" r="7.2" fill="none" stroke="currentColor" strokeWidth="2" />
              </svg>
            </button>
          ) : null}
          <div className="map-unit">
            {(["hour", "day"] as RateUnit[]).map((unit) => (
              <button
                key={unit}
                type="button"
                className={rateUnit === unit ? "active" : undefined}
                onClick={() => setRateUnit(unit)}
              >
                {unit === "hour" ? t("offer.unitHour") : t("offer.unitDay")}
              </button>
            ))}
          </div>
          {selectedVisible ? (
            <section className="spot-sheet">
              <header>
                <div className="sheet-prices">
                  <strong>{selectedPrices[0]}</strong>
                  {selectedPrices[1] ? <span>{selectedPrices[1]}</span> : null}
                </div>
                <button type="button" className="icon-btn" onClick={closeSheet} aria-label={t("map.close")}>
                  ×
                </button>
              </header>
                  {selectedVisible.photos.length ? (
                    <div className="gallery">
                      {selectedVisible.photos.map((photo, index) => (
                        <button key={photo.id} type="button" onClick={() => setPhotoIndex(index)}>
                          <img src={photo.url} alt="" />
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <h3>{selectedVisible.title}</h3>
                  <div className="tags">
                    {spotTags(selectedVisible, t).map((tag) => (
                      <span key={tag}>{tag}</span>
                    ))}
                  </div>
                  <p>
                    {spotPlace(selectedVisible, t("spot.approximate"))}
                  </p>
                  {selectedVisible.availability ? <p>{selectedVisible.availability}</p> : null}
                  <button type="button" className="owner-row" onClick={() => navigate(`/profile/${selectedVisible.ownerId}`)}>
                    <Avatar name={selectedVisible.ownerName} size={28} />
                    <span>{selectedVisible.ownerName}</span>
                    {selectedVisible.ownerRating != null ? (
                      <span className="muted">
                        {formatNumber(selectedVisible.ownerRating, 1)} ({selectedVisible.ownerRatingCount})
                      </span>
                    ) : null}
                  </button>
                  {selectedVisible.description ? <p className="sheet-desc">{selectedVisible.description}</p> : null}
                  <div className="cta-row">
                    <button
                      type="button"
                      className="btn primary"
                      disabled={busy !== null}
                      onClick={() => {
                        if (!token) {
                          navigate("/login");
                          return;
                        }
                        void withSpot("book", async (authToken, spot) => {
                          const { conversationId } = await api.bookSpot(authToken, spot.id, search.currentPeriod(), undefined, rateUnit);
                          return chatPath(conversationId, spot, false);
                        });
                      }}
                    >
                      {user ? `${t("map.book")} · ${periodText.main}` : t("map.signInToBook")}
                    </button>
                    {user ? (
                      <button
                        type="button"
                        className="btn ghost"
                        disabled={busy !== null}
                        onClick={() =>
                          void withSpot("chat", async (authToken, spot) => {
                            const { conversationId } = await api.startConversation(authToken, spot.id);
                            return chatPath(conversationId, spot, true);
                          })
                        }
                      >
                        {t("map.contact")}
                      </button>
                    ) : null}
                  </div>
            </section>
          ) : null}
        </div>
      </div>

      {photoIndex != null && selectedVisible?.photos[photoIndex]
        ? createPortal(
            <div
              className="lightbox"
              role="dialog"
              aria-modal="true"
              aria-label={t("map.openPhoto")}
              onClick={() => setPhotoIndex(null)}
            >
              <img src={selectedVisible.photos[photoIndex].url} alt="" />
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
