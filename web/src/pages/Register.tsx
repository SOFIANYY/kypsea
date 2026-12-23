import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AppleSignIn } from "../components/AppleSignIn.tsx";
import { GoogleSignIn } from "../components/GoogleSignIn.tsx";
import { useAuth } from "../lib/auth.tsx";
import { errorMessage } from "../lib/errors.ts";

export function RegisterPage() {
  const { t } = useTranslation();
  const { signUp, token, ready } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  if (ready && token) return <Navigate to="/" replace />;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await signUp(username.trim(), email.trim(), password);
      setSentTo(result.email);
    } catch (err) {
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
              sentTo ? (
                <div className="auth-card">
                  <img className="auth-logo" src="/logo-green.png" alt="Kypsea" />
                  <h1>{t("auth.checkEmailTitle")}</h1>
                  <p className="muted">{t("auth.checkEmailBody", { email: sentTo })}</p>
                  <p className="auth-switch">
                    <Link to="/login">{t("auth.goToSignIn")}</Link>
                  </p>
                </div>
              ) : (
              <form className="auth-card" onSubmit={onSubmit}>
                <img className="auth-logo" src="/logo-green.png" alt="Kypsea" />
                <h1>{t("auth.registerTitle")}</h1>
                <p className="muted">{t("auth.registerSubtitle")}</p>
                <label>
                  {t("auth.username")}
                  <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
                </label>
                <label>
                  {t("auth.email")}
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
                </label>
                <label>
                  {t("auth.password")}
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                    required
                  />
                </label>
                {error ? <p className="error">{error}</p> : null}
                <button type="submit" className="btn primary wide" disabled={busy}>
                  {t("auth.register")}
                </button>
                <div className="social-auth">
                  <p className="auth-divider">{t("auth.or")}</p>
                  <div className="social-buttons">
                    {google}
                    {apple}
                  </div>
                </div>
                <p className="auth-switch">
                  <Link to="/login">{t("auth.goToSignIn")}</Link>
                </p>
              </form>
              )
            )}
          </AppleSignIn>
        )}
      </GoogleSignIn>
    </div>
  );
}
