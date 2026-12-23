import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../lib/auth.tsx";
import { Avatar } from "./Avatar.tsx";

export function AccountMenu() {
  const { t } = useTranslation();
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!user) return null;

  return (
    <div className="account-menu" ref={rootRef}>
      <button
        type="button"
        className={open ? "account-trigger is-open" : "account-trigger"}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={t("menu.open")}
        onClick={() => setOpen((value) => !value)}
      >
        <Avatar name={user.displayName} uri={user.avatarUrl} size={32} />
        <span className="account-trigger-copy">
          <span className="account-trigger-label">{t("tabs.account")}</span>
          <span className="account-trigger-name">{user.displayName}</span>
        </span>
        <span className="account-chevron" aria-hidden>
          ▾
        </span>
      </button>
      {open ? (
        <div className="account-dropdown" role="menu">
          <div className="account-dropdown-head">
            <Avatar name={user.displayName} uri={user.avatarUrl} size={40} />
            <div>
              <strong>{user.displayName}</strong>
              <span>@{user.username}</span>
            </div>
          </div>
          <Link to="/account" role="menuitem" onClick={() => setOpen(false)}>
            {t("menu.account")}
          </Link>
          <Link to="/settings" role="menuitem" onClick={() => setOpen(false)}>
            {t("menu.settings")}
          </Link>
          <Link to="/privacy" role="menuitem" onClick={() => setOpen(false)}>
            {t("menu.privacy")}
          </Link>
          <Link to="/terms" role="menuitem" onClick={() => setOpen(false)}>
            {t("menu.terms")}
          </Link>
          <button
            type="button"
            className="account-menu-item danger"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              signOut();
              navigate("/");
            }}
          >
            {t("profile.signOut")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
