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

type GoogleAccounts = {
  accounts: {
    id: {
      initialize: (config: {
        client_id: string;
        callback: (response: { credential: string }) => void;
        auto_select?: boolean;
      }) => void;
      renderButton: (parent: HTMLElement, options: Record<string, string | number>) => void;
      cancel: () => void;
    };
  };
};

function googleAccounts() {
  return (window as Window & { google?: GoogleAccounts }).google;
}

export function GoogleSignIn({
  onSuccess,
  children,
}: {
  onSuccess: () => void;
  children: (button: ReactNode) => ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const { signInWithGoogle, completeGoogleSignup } = useAuth();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onCredential(credential: string) {
    try {
      setBusy(true);
      setError(null);
      const pending = await signInWithGoogle(credential);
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
      await completeGoogleSignup(draft.signupToken, username.trim());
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
          {t("auth.googleContinue")}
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
        <GoogleButton language={i18n.language} busy={busy} error={error} onCredential={(credential) => void onCredential(credential)} />,
      )}
    </>
  );
}

function GoogleButton({
  language,
  busy,
  error,
  onCredential,
}: {
  language: string;
  busy: boolean;
  error: string | null;
  onCredential: (credential: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const onCredentialRef = useRef(onCredential);
  onCredentialRef.current = onCredential;
  const [clientId, setClientId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .googleConfig()
      .then((config) => {
        if (!cancelled) setClientId(config.clientId);
      })
      .catch(() => {
        if (!cancelled) setClientId(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const parent = host.current;
    if (!clientId || !parent) return;
    let cancelled = false;
    const lang = language.slice(0, 2);
    const script = document.createElement("script");
    script.src = `https://accounts.google.com/gsi/client?hl=${encodeURIComponent(lang)}`;
    script.async = true;
    script.onload = () => {
      const google = googleAccounts();
      if (cancelled || !google) return;
      parent.replaceChildren();
      google.accounts.id.initialize({
        client_id: clientId,
        auto_select: false,
        callback: (response) => onCredentialRef.current(response.credential),
      });
      google.accounts.id.renderButton(parent, {
        type: "icon",
        theme: "outline",
        size: "large",
        shape: "circle",
        locale: lang,
      });
    };
    document.head.appendChild(script);
    return () => {
      cancelled = true;
      script.remove();
      parent.replaceChildren();
      googleAccounts()?.accounts.id.cancel();
    };
  }, [clientId, language]);

  if (!clientId) return null;

  return (
    <>
      <div className={`google-button${busy ? " busy" : ""}`} ref={host} />
      {error ? <p className="error social-error">{error}</p> : null}
    </>
  );
}
