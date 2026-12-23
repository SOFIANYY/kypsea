import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../lib/auth.tsx";
import { errorMessage } from "../lib/errors.ts";

export function VerifyEmailPage() {
  const { t } = useTranslation();
  const { verifyEmail } = useAuth();
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    verifyEmail(token)
      .then(() => setDone(true))
      .catch((err) => setError(errorMessage(err, t)));
  }, [token, verifyEmail, t]);

  return (
    <div className="auth-page">
      <div className="auth-card">
        <img className="auth-logo" src="/logo-green.png" alt="Kypsea" />
        <h1>{t("auth.verifyTitle")}</h1>
        {done ? <p className="muted">{t("auth.verifyDone")}</p> : null}
        {error ? <p className="error">{error}</p> : null}
        {!done && !error ? <p className="muted">{t("auth.verifyWorking")}</p> : null}
        <p className="auth-switch">
          <Link to={done ? "/" : "/login"}>{done ? t("auth.continue") : t("auth.goToSignIn")}</Link>
        </p>
      </div>
    </div>
  );
}
