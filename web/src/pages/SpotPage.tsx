import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { PeriodCalendar } from "../components/PeriodCalendar.tsx";
import { api, type Period, type RateUnit, type Spot } from "../lib/api.ts";
import { useAuth } from "../lib/auth.tsx";
import { errorMessage } from "../lib/errors.ts";
import { formatNumber, formatRange, spotPlace } from "../lib/format.ts";
import { priceLabels, rateAmount } from "../lib/pricing.ts";

function spotTags(spot: Spot, t: TFunction) {
  const tags = [t(`spotType.${spot.spotType}`)];
  if (spot.isCovered) tags.push(t("spotTags.covered"));
  if (spot.hasEvCharging) tags.push(t("spotTags.evCharging"));
  if (spot.maxHeightM) tags.push(t("spotTags.maxHeight", { height: formatNumber(spot.maxHeightM) }));
  return tags;
}

function nowPeriod(): Period {
  const from = new Date();
  return { from, to: new Date(from.getTime() + 60 * 60 * 1000) };
}

export function SpotPage() {
  const { id } = useParams();
  const spotId = Number(id);
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { token, user } = useAuth();
  const [spot, setSpot] = useState<Spot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [photo, setPhoto] = useState(0);
  const [isNow, setIsNow] = useState(true);
  const [chosen, setChosen] = useState<Period>(nowPeriod);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [rateUnit, setRateUnit] = useState<RateUnit>("hour");
  const [busy, setBusy] = useState(false);

  const period = isNow ? nowPeriod() : chosen;
  const fromKey = isNow ? "now" : chosen.from.toISOString();
  const toKey = isNow ? "hour" : chosen.to.toISOString();

  useEffect(() => {
    let cancelled = false;
    setSpot(null);
    setError(null);
    api
      .spot(spotId)
      .then((result) => {
        if (cancelled) return;
        setSpot(result.spot);
        setRateUnit(result.spot.pricePerHour != null ? "hour" : "day");
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err, t));
      });
    return () => {
      cancelled = true;
    };
  }, [spotId, t]);

  useEffect(() => {
    if (!spot) return;
    let cancelled = false;
    setAvailable(null);
    const stay = isNow ? nowPeriod() : chosen;
    api
      .spotAvailability(spot.id, stay)
      .then((result) => {
        if (!cancelled) setAvailable(result.available);
      })
      .catch(() => {
        if (!cancelled) setAvailable(null);
      });
    return () => {
      cancelled = true;
    };
  }, [spot, isNow, fromKey, toKey, chosen]);

  async function book() {
    if (!spot) return;
    if (!token) {
      navigate("/login");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { conversationId } = await api.bookSpot(token, spot.id, period, undefined, rateUnit);
      navigate(`/messages/${conversationId}?title=${encodeURIComponent(spot.ownerName)}`);
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  if (!spot) {
    return (
      <div className="page narrow">
        {error ? <p className="error">{error}</p> : <p className="muted">…</p>}
      </div>
    );
  }

  const mine = user?.id === spot.ownerId;
  const canBook = spot.available && available === true && !mine;

  return (
    <div className="page">
      <Link to={`/profile/${spot.ownerId}/spots`} className="text-btn">
        ← {t("spot.listTitle", { name: spot.ownerName })}
      </Link>
      <div className="product">
        <section className="product-main">
          {spot.photos[photo] ? <img className="product-hero" src={spot.photos[photo].url} alt="" /> : null}
          {spot.photos.length > 1 ? (
            <div className="product-thumbs">
              {spot.photos.map((item, index) => (
                <button
                  key={item.id}
                  type="button"
                  className={index === photo ? "is-selected" : undefined}
                  onClick={() => setPhoto(index)}
                >
                  <img src={item.url} alt="" />
                </button>
              ))}
            </div>
          ) : null}
          <h1>{spot.title}</h1>
          <p>
            {spotPlace(spot, t("spot.approximate"))}
          </p>
          <div className="tags">
            {spotTags(spot, t).map((tag) => (
              <span key={tag}>{tag}</span>
            ))}
          </div>
          {spot.description ? <p className="sheet-desc">{spot.description}</p> : null}
          {spot.availability ? <p>{spot.availability}</p> : null}
          <Link to={`/profile/${spot.ownerId}`} className="owner-row">
            {spot.ownerName}
            {spot.ownerRating != null ? (
              <span className="muted">
                {formatNumber(spot.ownerRating, 1)} ({spot.ownerRatingCount})
              </span>
            ) : null}
          </Link>
        </section>
        <aside className="product-panel">
          <p className="product-prices">{priceLabels(spot, t).join(" · ")}</p>
          <div className="product-units">
            {(["hour", "day"] as RateUnit[])
              .filter((unit) => rateAmount(spot, unit) != null)
              .map((unit) => (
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
          <button
            type="button"
            className={isNow ? "chip-mini active" : "chip-mini"}
            onClick={() => {
              setIsNow(true);
              setAvailable(null);
            }}
          >
            {t("dates.nowOneHour")}
          </button>
          <PeriodCalendar
            isNow={isNow}
            from={period.from}
            to={period.to}
            onChange={(next) => {
              setChosen(next);
              setIsNow(false);
              setAvailable(null);
            }}
          />
          <p className="product-range">{formatRange(period.from.toISOString(), period.to.toISOString())}</p>
          {available == null ? (
            <p className="muted">{t("spot.checking")}</p>
          ) : (
            <p className={available && spot.available ? "avail-ok" : "avail-no"}>
              {available && spot.available ? t("spot.available") : t("spot.taken")}
            </p>
          )}
          {error ? <p className="error">{error}</p> : null}
          {mine ? (
            <Link to={`/spots/${spot.id}/edit`} className="btn ghost">
              {t("offer.edit")}
            </Link>
          ) : (
            <button type="button" className="btn primary" disabled={busy || !canBook} onClick={() => void book()}>
              {token ? t("map.book") : t("map.signInToBook")}
            </button>
          )}
        </aside>
      </div>
    </div>
  );
}
