import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AppleSignIn } from "../components/AppleSignIn.tsx";
import { GoogleSignIn } from "../components/GoogleSignIn.tsx";
import { ApiError, api } from "../lib/api.ts";
import { useAuth } from "../lib/auth.tsx";
import { errorMessage } from "../lib/errors.ts";

export function LoginPage() {
  const { t } = useTranslation();
  const { signIn, token, ready } = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [unverified, setUnverified] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (ready && token) return <Navigate to="/" replace />;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    setUnverified(false);
    try {
      await signIn(identifier.trim(), password);
      navigate("/");
    } catch (err) {
      setUnverified(err instanceof ApiError && err.code === "EMAIL_NOT_VERIFIED");
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <GoogleSignIn onSuccess={() => navigate("/")}>
        {(google) => (
          <AppleSignIn onSuccess={() => navigate("/")}>
            {(apple) => (
              <form className="auth-card" onSubmit={onSubmit}>
                <img className="auth-logo" src="/logo-green.png" alt="Kypsea" />
                <p className="muted">{t("auth.tagline")}</p>
                <label>
                  {t("auth.identifier")}
                  <input value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" required />
                </label>
                <label>
                  {t("auth.password")}
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    required
                  />
                </label>
                {error ? <p className="error">{error}</p> : null}
                {notice ? <p className="muted">{notice}</p> : null}
                {unverified && identifier.includes("@") ? (
                  <button
                    type="button"
                    className="btn wide"
                    disabled={busy}
                    onClick={() => {
                      setBusy(true);
                      api
                        .resendVerification(identifier.trim())
                        .then(() => setNotice(t("auth.verificationSent")))
                        .catch((err) => setError(errorMessage(err, t)))
                        .finally(() => setBusy(false));
                    }}
                  >
                    {t("auth.resendVerification")}
                  </button>
                ) : null}
                <button type="submit" className="btn primary wide" disabled={busy}>
                  {t("auth.signIn")}
                </button>
                <div className="social-auth">
                  <p className="auth-divider">{t("auth.or")}</p>
                  <div className="social-buttons">
                    {google}
                    {apple}
                  </div>
                </div>
                <p className="auth-switch">
                  <Link to="/register">{t("auth.goToRegister")}</Link>
                </p>
              </form>
            )}
          </AppleSignIn>
        )}
      </GoogleSignIn>
    </div>
  );
}
