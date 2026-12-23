import { useTranslation } from "react-i18next";
import type { Rental, RentalStatus } from "../lib/api.ts";
import { formatHour, formatRange } from "../lib/format.ts";
import { phaseOf, type Phase } from "../lib/rentals.ts";

const PHASE_CLASS: Record<Phase, string> = {
  requested: "phase-requested",
  confirmed: "phase-confirmed",
  awaiting_payment: "phase-awaiting",
  ongoing: "phase-ongoing",
  ended: "phase-ended",
  declined: "phase-declined",
  cancelled: "phase-cancelled",
  expired: "phase-cancelled",
};

export function RentalCard({
  rental,
  busy,
  onStatus,
  title,
  subtitle,
  compact,
  onPress,
  onReview,
  onPay,
}: {
  rental: Rental;
  busy: boolean;
  onStatus: (status: RentalStatus) => void;
  title?: string;
  subtitle?: string;
  compact?: boolean;
  onPress?: () => void;
  onReview?: () => void;
  onPay?: () => void;
}) {
  const { t } = useTranslation();
  const phase = phaseOf(rental);
  const isOwner = rental.role === "owner";
  const canCancel =
    (phase === "requested" && !isOwner) ||
    (phase === "awaiting_payment" && !isOwner) ||
    (phase === "confirmed" && new Date(rental.startsAt).getTime() > Date.now());
  const canPay = phase === "awaiting_payment" && !isOwner && Boolean(onPay);
  const canAccept = phase === "requested" && isOwner;
  const canRate = Boolean(rental.canReview && onReview);
  const hasActions = !busy && (canAccept || canCancel || canRate || canPay);

  return (
    <article
      className={compact ? "rental-card is-compact" : "rental-card"}
      onClick={onPress}
      role={onPress ? "button" : undefined}
    >
      <div className="rental-main">
        {title ? <h3 className="rental-title">{title}</h3> : null}
        <p className="rental-dates">{formatRange(rental.startsAt, rental.endsAt)}</p>
        {subtitle ? <p className="rental-sub muted">{subtitle}</p> : null}
        {canPay && rental.payBy ? (
          <p className="rental-sub muted">{t("rental.payBy", { time: formatHour(new Date(rental.payBy)) })}</p>
        ) : null}
      </div>
      <div className="rental-top">
        <span className={`phase ${PHASE_CLASS[phase]}`}>{t(`rental.status.${phase}`)}</span>
        {phase === "ended" && rental.reviewed ? <span className="reviewed">{t("rental.reviewed")}</span> : null}
      </div>
      {busy ? (
        <p className="muted">…</p>
      ) : hasActions ? (
        <div className="rental-actions">
          {canAccept ? (
            <>
              <button
                type="button"
                className="btn ghost danger"
                onClick={(event) => {
                  event.stopPropagation();
                  onStatus("declined");
                }}
              >
                {t("rental.decline")}
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={(event) => {
                  event.stopPropagation();
                  onStatus("confirmed");
                }}
              >
                {t("rental.accept")}
              </button>
            </>
          ) : null}
          {canPay ? (
            <button
              type="button"
              className="btn primary"
              onClick={(event) => {
                event.stopPropagation();
                onPay?.();
              }}
            >
              {t("rental.pay")}
            </button>
          ) : null}
          {canCancel ? (
            <button
              type="button"
              className="btn ghost"
              onClick={(event) => {
                event.stopPropagation();
                onStatus("cancelled");
              }}
            >
              {t("rental.cancel")}
            </button>
          ) : null}
          {rental.canReview && onReview ? (
            <button
              type="button"
              className="btn primary"
              onClick={(event) => {
                event.stopPropagation();
                onReview();
              }}
            >
              {t("rental.rate")}
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
