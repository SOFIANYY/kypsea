import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../lib/auth.tsx";
import { ProfileView } from "./Profile.tsx";

export function AccountPage() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const confirmed = Boolean((location.state as { payoutConfirmed?: boolean } | null)?.payoutConfirmed);

  function closeConfirmation() {
    navigate("/account", { replace: true, state: null });
  }

  if (!user) return null;
  return (
    <>
      <ProfileView userId={user.id} />
      {confirmed ? (
        <div className="dialog-backdrop" onClick={closeConfirmation}>
          <div
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="payout-confirmed-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="payout-confirmed-title">{t("payout.saved")}</h2>
            <p>{t("payout.ready")}</p>
            <button type="button" className="btn primary" onClick={closeConfirmation}>
              {t("map.close")}
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
