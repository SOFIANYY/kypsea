import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../lib/api.ts";
import { useAuth } from "../lib/auth.tsx";
import { errorMessage } from "../lib/errors.ts";

type Draft = {
  signupToken: string;
  email: string;
  suggestedUsername: string;
};

type AppleAuth = {
  auth: {
    init: (config: {
      clientId: string;
      scope: string;
      redirectURI: string;
      state: string;
      nonce: string;
      usePopup: boolean;
    }) => void;
    signIn: () => Promise<{
      authorization: { id_token: string; code: string };
      user?: { email?: string; name?: { firstName?: string; lastName?: string } };
    }>;
  };
};

function appleId() {
  return (window as Window & { AppleID?: AppleAuth }).AppleID;
}

function randomNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function AppleSignIn({
  onSuccess,
  children,
}: {
  onSuccess: () => void;
  children: (button: ReactNode) => ReactNode;
}) {
  const { t } = useTranslation();
  const { signInWithApple, completeAppleSignup } = useAuth();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onApple(idToken: string, nonce: string, fullName?: { firstName?: string; lastName?: string }) {
    try {
      setBusy(true);
      setError(null);
      const pending = await signInWithApple(idToken, nonce, fullName);
      if (pending) {
        setUsername(pending.suggestedUsername);
        setDraft(pending);
        return;
      }
      onSuccess();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function onUsername(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    try {
      setBusy(true);
      setError(null);
      await completeAppleSignup(draft.signupToken, username.trim());
      onSuccess();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  if (draft) {
    return (
      <form className="auth-card" onSubmit={onUsername}>
        <img className="auth-logo" src="/logo-green.png" alt="Kypsea" />
        <h1>{t("auth.chooseUsername")}</h1>
        <p className="muted">{t("auth.chooseUsernameHint", { email: draft.email })}</p>
        <label>
          {t("auth.username")}
          <input
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            required
            minLength={3}
            maxLength={30}
          />
        </label>
        {error ? <p className="error">{error}</p> : null}
        <button type="submit" className="btn primary wide" disabled={busy}>
          {t("auth.appleContinue")}
        </button>
        <p className="auth-switch">
          <button
            type="button"
            onClick={() => {
              setDraft(null);
              setError(null);
            }}
          >
            {t("dates.cancel")}
          </button>
        </p>
      </form>
    );
  }

  return (
    <>
      {children(
        <AppleButton busy={busy} error={error} onApple={(idToken, nonce, fullName) => void onApple(idToken, nonce, fullName)} />,
      )}
    </>
  );
}

function AppleButton({
  busy,
  error,
  onApple,
}: {
  busy: boolean;
  error: string | null;
  onApple: (idToken: string, nonce: string, fullName?: { firstName?: string; lastName?: string }) => void;
}) {
  const { t } = useTranslation();
  const onAppleRef = useRef(onApple);
  onAppleRef.current = onApple;
  const [ready, setReady] = useState(false);
  const configRef = useRef<{ clientId: string; redirectUri: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .appleConfig()
      .then((config) => {
        if (cancelled || !config.clientId) return;
        configRef.current = { clientId: config.clientId, redirectUri: config.redirectUri };
        const script = document.createElement("script");
        script.src = "https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js";
        script.async = true;
        script.onload = () => {
          if (!cancelled) setReady(true);
        };
        document.head.appendChild(script);
      })
      .catch(() => {
        if (!cancelled) setReady(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function click() {
    const config = configRef.current;
    const AppleID = appleId();
    if (!config || !AppleID) return;
    const nonce = randomNonce();
    AppleID.auth.init({
      clientId: config.clientId,
      scope: "name email",
      redirectURI: config.redirectUri,
      state: randomNonce(),
      nonce,
      usePopup: true,
    });
    try {
      const result = await AppleID.auth.signIn();
      onAppleRef.current(result.authorization.id_token, nonce, result.user?.name);
    } catch {
      // User closed the popup — ignore.
    }
  }

  if (!ready) return null;

  return (
    <>
      <button
        type="button"
        className={`apple-button${busy ? " busy" : ""}`}
        onClick={() => void click()}
        disabled={busy}
        aria-label={t("auth.continueWithApple")}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M13 3.5c.73-.83 1.94-1.46 2.94-1.5.13 1.17-.34 2.35-1.04 3.19-.69.85-1.83 1.51-2.95 1.42-.15-1.15.41-2.35 1.05-3.11"
          />
        </svg>
      </button>
      {error ? <p className="error social-error">{error}</p> : null}
    </>
  );
}
