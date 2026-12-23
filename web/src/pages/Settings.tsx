import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { api } from "../lib/api.ts";
import { useAuth } from "../lib/auth.tsx";
import { errorMessage } from "../lib/errors.ts";
import { LANGUAGE_LABELS, setAppLanguage, SUPPORTED_LANGUAGES, type Language } from "../lib/i18n.ts";

export function SettingsPage() {
  const { t, i18n } = useTranslation();
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const language = (SUPPORTED_LANGUAGES.includes(i18n.language as Language) ? i18n.language : "fr") as Language;

  if (!user) return null;

  return (
    <div className="page narrow">
      <header className="page-intro">
        <p className="page-kicker">{t("tabs.account")}</p>
        <h1>{t("settings.title")}</h1>
      </header>
      <section className="panel">
        <h2>{t("settings.account")}</h2>
        <p className="panel-row">
          <span>{t("auth.email")}</span>
          <strong>{user.email}</strong>
        </p>
        <p className="panel-row">
          <span>{t("auth.username")}</span>
          <strong>@{user.username}</strong>
        </p>
      </section>
      <PayoutSection />
      <section className="panel">
        <label>
          {t("profile.language")}
          <span className="field-hint">{t("settings.languageHint")}</span>
          <select value={language} onChange={(e) => setAppLanguage(e.target.value as Language)}>
            {SUPPORTED_LANGUAGES.map((code) => (
              <option key={code} value={code}>
                {LANGUAGE_LABELS[code]}
              </option>
            ))}
          </select>
        </label>
      </section>
      <button
        type="button"
        className="btn ghost danger"
        onClick={() => {
          signOut();
          navigate("/");
        }}
      >
        {t("profile.signOut")}
      </button>
    </div>
  );
}

function PayoutSection() {
  const { t } = useTranslation();
  const { token } = useAuth();
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [testMode, setTestMode] = useState(true);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [iban, setIban] = useState("");
  const [phone, setPhone] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) return;
    api.payout(token).then((result) => {
      setReady(result.ready);
      setTestMode(result.testMode);
    }).catch(() => {});
  }, [token]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!token) return;
    setBusy(true);
    setError(null);
    const [year, month, day] = birthDate.split("-").map(Number);
    try {
      const result = await api.savePayout(token, {
        firstName,
        lastName,
        iban,
        phone,
        birthYear: year,
        birthMonth: month,
        birthDay: day,
        address,
        city,
        postalCode,
        termsAccepted: testMode || termsAccepted,
      });
      if (!result.ready) {
        setError(t("errors.PAYOUT_INCOMPLETE"));
        return;
      }
      navigate("/account", { state: { payoutConfirmed: true } });
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <h2>{t("payout.title")}</h2>
      <p className="field-hint">{t("payout.hint")}</p>
      {ready ? <p>{t("payout.ready")}</p> : null}
      <form className="stack" onSubmit={(event) => void save(event)}>
        <label>
          {t("payout.firstName")}
          <input value={firstName} onChange={(event) => setFirstName(event.target.value)} autoComplete="given-name" required />
        </label>
        <label>
          {t("payout.lastName")}
          <input value={lastName} onChange={(event) => setLastName(event.target.value)} autoComplete="family-name" required />
        </label>
        <label>
          {t("payout.iban")}
          <input value={iban} onChange={(event) => setIban(event.target.value)} autoComplete="off" spellCheck={false} required />
          <span className="field-hint">{t("payout.testHint")}</span>
        </label>
        {testMode ? null : (
          <>
            <label>
              {t("payout.phone")}
              <input value={phone} onChange={(event) => setPhone(event.target.value)} autoComplete="tel" placeholder="+33612345678" required />
            </label>
            <label>
              {t("payout.birthDate")}
              <input type="date" value={birthDate} onChange={(event) => setBirthDate(event.target.value)} required />
            </label>
            <label>
              {t("payout.address")}
              <input value={address} onChange={(event) => setAddress(event.target.value)} autoComplete="street-address" required />
            </label>
            <label>
              {t("payout.postalCode")}
              <input value={postalCode} onChange={(event) => setPostalCode(event.target.value)} autoComplete="postal-code" required />
            </label>
            <label>
              {t("payout.city")}
              <input value={city} onChange={(event) => setCity(event.target.value)} autoComplete="address-level2" required />
            </label>
            <label className="check">
              <input type="checkbox" checked={termsAccepted} onChange={(event) => setTermsAccepted(event.target.checked)} required />
              <span>
                {t("payout.agreement")}{" "}
                <a href="https://stripe.com/connect-account/legal" target="_blank" rel="noreferrer">
                  {t("payout.stripeAgreement")}
                </a>
              </span>
            </label>
          </>
        )}
        {error ? <p className="error">{error}</p> : null}
        {testMode ? (
          <p className="field-hint">
            {t("payout.agreement")}{" "}
            <a href="https://stripe.com/connect-account/legal" target="_blank" rel="noreferrer">
              {t("payout.stripeAgreement")}
            </a>
            .
          </p>
        ) : null}
        <button type="submit" className="btn primary" disabled={busy}>
          {busy ? "…" : t("payout.save")}
        </button>
      </form>
    </section>
  );
}
