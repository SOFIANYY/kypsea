import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CheckoutDialog } from "../components/CheckoutDialog.tsx";
import { RentalCard } from "../components/RentalCard.tsx";
import { api, type Rental, type RentalStatus, type Role, type Spot } from "../lib/api.ts";
import { useAuth } from "../lib/auth.tsx";
import { errorMessage } from "../lib/errors.ts";
import { priceLabels } from "../lib/pricing.ts";
import { useRealtimeEvents } from "../lib/realtime.tsx";
import { sortRentals } from "../lib/rentals.ts";
import { ReviewDialog } from "./ReviewDialog.tsx";

type Owned = { spot: Spot; rentals: Rental[] };

export function BookingsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { token } = useAuth();
  const [owned, setOwned] = useState<Owned[] | null>(null);
  const [rented, setRented] = useState<Rental[]>([]);
  const [tab, setTab] = useState<Role | null>(null);
  const [busyRental, setBusyRental] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<Rental | null>(null);
  const [paying, setPaying] = useState<Rental | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setError(null);
      const result = await api.bookings(token);
      setOwned(result.owned);
      setRented(result.rented);
    } catch (err) {
      setError(errorMessage(err, t));
    }
  }, [token, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeEvents((event) => {
    if (event.type === "rental") void load();
  });

  async function changeStatus(rental: Rental, status: RentalStatus) {
    if (!token) return;
    try {
      setBusyRental(rental.id);
      setError(null);
      await api.setRentalStatus(token, rental.id, status);
      await load();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusyRental(null);
    }
  }

  if (!owned) {
    return (
      <div className="page">
        {error ? <p className="error">{error}</p> : <p className="muted">…</p>}
      </div>
    );
  }

  const pending = owned.reduce(
    (count, item) => count + item.rentals.filter((rental) => rental.status === "requested").length,
    0,
  );
  const role: Role = tab ?? (owned.length > 0 ? "owner" : "renter");

  function renderCard(rental: Rental, title: string, subtitle?: string) {
    return (
      <RentalCard
        key={rental.id}
        compact
        rental={rental}
        title={title}
        subtitle={subtitle}
        busy={busyRental === rental.id}
        onStatus={(status) => void changeStatus(rental, status)}
        onPress={() => navigate(`/messages/${rental.conversationId}?title=${encodeURIComponent(rental.otherName)}`)}
        onReview={() => setReviewing(rental)}
        onPay={undefined}
      />
    );
  }

  return (
    <div className="page bookings-page">
      <header className="bookings-head">
        <h1>{t("tabs.bookings")}</h1>
        <div className="tabs compact">
          {(["owner", "renter"] as Role[]).map((item) => (
            <button
              key={item}
              type="button"
              className={role === item ? "tab active" : "tab"}
              onClick={() => setTab(item)}
            >
              {item === "owner" ? t("bookings.owned") : t("bookings.rented")}
              {item === "owner" && pending > 0 ? <span className="nav-badge">{pending}</span> : null}
            </button>
          ))}
        </div>
      </header>
      {error ? <p className="error">{error}</p> : null}
      {role === "owner" ? (
        owned.length === 0 ? (
          <div className="empty">
            <p>{t("bookings.noSpots")}</p>
            <button type="button" className="btn primary" onClick={() => navigate("/")}>
              {t("bookings.explore")}
            </button>
          </div>
        ) : (
          <div className="booking-list">
            {owned.map(({ spot, rentals }) => (
              <section key={spot.id} className="booking-spot">
                <div className="booking-spot-row">
                  {spot.photos[0] ? <img src={spot.photos[0].url} alt="" /> : null}
                  <div className="booking-spot-copy">
                    <h2>{spot.title}</h2>
                    <p className="muted">{spot.address}</p>
                  </div>
                  <div className="booking-spot-meta">
                    <span>{priceLabels(spot, t).join(" · ")}</span>
                    <small>
                      {rentals.length > 0
                        ? t("bookings.count", { count: rentals.length })
                        : t("bookings.noBookings")}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="booking-edit"
                    title={t("offer.edit")}
                    aria-label={t("offer.edit")}
                    onClick={() => navigate(`/spots/${spot.id}/edit`)}
                  >
                    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
                      <path
                        fill="currentColor"
                        d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25Zm17.71-10.04a1 1 0 0 0 0-1.41l-2.51-2.51a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 2-1.66Z"
                      />
                    </svg>
                  </button>
                </div>
                {rentals.length > 0 ? (
                  <div className="booking-rentals">
                    {sortRentals(rentals).map((rental) => renderCard(rental, rental.otherName))}
                  </div>
                ) : null}
              </section>
            ))}
          </div>
        )
      ) : rented.length === 0 ? (
        <div className="empty">
          <p>{t("bookings.noRentals")}</p>
          <button type="button" className="btn primary" onClick={() => navigate("/")}>
            {t("bookings.explore")}
          </button>
        </div>
      ) : (
        <div className="booking-list">
          {sortRentals(rented).map((rental) => renderCard(rental, rental.spotTitle, rental.spotAddress))}
        </div>
      )}
      {paying && token ? (
        <CheckoutDialog
          token={token}
          rentalId={paying.id}
          conversationId={paying.conversationId}
          title={paying.spotTitle}
          onClose={() => setPaying(null)}
          onPaid={() => {
            setPaying(null);
            void load();
          }}
        />
      ) : null}
      {reviewing ? (
        <ReviewDialog
          rental={reviewing}
          onClose={() => setReviewing(null)}
          onDone={() => {
            setReviewing(null);
            void load();
          }}
        />
      ) : null}
    </div>
  );
}
