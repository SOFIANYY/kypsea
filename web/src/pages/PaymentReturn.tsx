import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { api, type Rental } from "../lib/api.ts";
import { useAuth } from "../lib/auth.tsx";
import { errorMessage } from "../lib/errors.ts";
import { formatRange } from "../lib/format.ts";

export function PaymentReturnPage() {
  const { t } = useTranslation();
  const { token } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const rentalId = Number(params.get("rental"));
  const paymentIntentId = params.get("payment_intent");
  const redirectStatus = params.get("redirect_status");
  const conversationParam = Number(params.get("conversation"));
  const handed = (location.state as { rental?: Rental } | null)?.rental ?? null;
  const [rental, setRental] = useState<Rental | null>(handed);
  const [error, setError] = useState<string | null>(null);
  const failed = redirectStatus === "failed";

  useEffect(() => {
    if (handed || failed || !token || !paymentIntentId || !Number.isInteger(rentalId) || rentalId <= 0) return;
    let cancelled = false;
    (async () => {
      let lastError: unknown = null;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          const result = await api.payRental(token, rentalId, paymentIntentId);
          if (cancelled) return;
          setRental(result.rental);
          const clean = new URLSearchParams({ rental: String(rentalId), payment_intent: paymentIntentId });
          if (Number.isInteger(conversationParam) && conversationParam > 0) {
            clean.set("conversation", String(conversationParam));
          }
          navigate(`/pay/return?${clean}`, { replace: true, state: { rental: result.rental } });
          return;
        } catch (err) {
          lastError = err;
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      }
      if (!cancelled) setError(errorMessage(lastError, t));
    })();
    return () => {
      cancelled = true;
    };
  }, [conversationParam, failed, handed, navigate, paymentIntentId, rentalId, t, token]);

  const backTo = rental?.conversationId
    ? `/messages/${rental.conversationId}`
    : Number.isInteger(conversationParam) && conversationParam > 0
      ? `/messages/${conversationParam}`
      : "/bookings";

  return (
    <div className="page narrow">
      <header className="page-intro">
        <p className="page-kicker">{t("checkout.title")}</p>
        <h1>{rental ? t("checkout.confirmedTitle") : failed ? t("checkout.failedTitle") : t("checkout.returnLoading")}</h1>
      </header>
      {rental ? (
        <section className="panel">
          <p>{t("checkout.confirmedBody", { title: rental.spotTitle })}</p>
          <p className="muted">{formatRange(rental.startsAt, rental.endsAt)}</p>
          <p className="muted">{rental.spotAddress}</p>
          <Link className="btn primary pay-confirm-link" to={backTo}>
            {t("checkout.seeConversation")}
          </Link>
        </section>
      ) : failed || (!paymentIntentId && !handed) ? (
        <section className="panel">
          <p>{t("checkout.failedBody")}</p>
          <Link className="btn primary pay-confirm-link" to={backTo}>
            {t("checkout.seeConversation")}
          </Link>
        </section>
      ) : error ? (
        <p className="error">{error}</p>
      ) : (
        <p className="muted">{t("checkout.returnLoading")}</p>
      )}
    </div>
  );
}
