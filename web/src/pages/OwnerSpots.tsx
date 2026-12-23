import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { api, type Profile, type Spot } from "../lib/api.ts";
import { errorMessage } from "../lib/errors.ts";
import { spotPlace } from "../lib/format.ts";
import { priceLabels } from "../lib/pricing.ts";

export function OwnerSpotsPage() {
  const { id } = useParams();
  const userId = Number(id);
  const { t } = useTranslation();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [spots, setSpots] = useState<Spot[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setProfile(null);
    setSpots(null);
    setError(null);
    Promise.all([api.profile(userId), api.userSpots(userId)])
      .then(([person, listed]) => {
        if (cancelled) return;
        setProfile(person.profile);
        setSpots(listed.spots);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err, t));
      });
    return () => {
      cancelled = true;
    };
  }, [userId, t]);

  return (
    <div className="page narrow">
      <Link to={`/profile/${userId}`} className="text-btn">
        ← {profile?.displayName ?? t("nav.profile")}
      </Link>
      <header className="page-intro">
        <h1>{t("spot.listTitle", { name: profile?.displayName ?? "…" })}</h1>
      </header>
      {error ? <p className="error">{error}</p> : null}
      {!spots && !error ? <p className="muted">…</p> : null}
      {spots && spots.length === 0 ? <p className="muted">{t("spot.empty")}</p> : null}
      {spots && spots.length > 0 ? (
        <div className="owner-spots">
          {spots.map((spot) => (
            <Link key={spot.id} to={`/spots/${spot.id}`} className="owner-spot">
              {spot.photos[0] ? (
                <img src={spot.photos[0].url} alt="" />
              ) : (
                <span className="owner-spot-photo" />
              )}
              <div>
                <strong>{spot.title}</strong>
                <span className="muted">
                  {spotPlace(spot, t("spot.approximate"))}
                </span>
                <span>{priceLabels(spot, t).join(" · ")}</span>
              </div>
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}
