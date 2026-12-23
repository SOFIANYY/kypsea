import { Navigate, NavLink, Outlet } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../lib/auth.tsx";
import { useRealtime } from "../lib/realtime.tsx";
import { AccountMenu } from "./AccountMenu.tsx";

export function Layout() {
  const { t } = useTranslation();
  const { user, ready } = useAuth();
  const { unread } = useRealtime();

  return (
    <div className="shell">
      <header className="topnav">
        <div className="topnav-left">
          <NavLink to="/" end className="logo" aria-label="Kypsea">
            <img src="/logo-cream.png" alt="Kypsea" />
          </NavLink>
          <nav className="topnav-links">
            <NavLink to="/" end>
              {t("tabs.map")}
            </NavLink>
            {user ? (
              <>
                <NavLink to="/bookings">{t("tabs.bookings")}</NavLink>
                <NavLink to="/messages">
                  {t("tabs.messages")}
                  {unread > 0 ? <span className="nav-badge">{unread > 99 ? "99+" : unread}</span> : null}
                </NavLink>
              </>
            ) : null}
          </nav>
        </div>
        <div className="topnav-right">
          {user ? (
            <AccountMenu />
          ) : ready ? (
            <>
              <NavLink to="/login" className="nav-ghost">
                {t("nav.signIn")}
              </NavLink>
              <NavLink to="/register" className="nav-cta">
                {t("nav.register")}
              </NavLink>
            </>
          ) : null}
        </div>
      </header>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}

export function RequireAuth() {
  const { token, ready } = useAuth();
  if (!ready) return <div className="page-center muted">…</div>;
  if (!token) return <Navigate to="/login" replace />;
  return <Outlet />;
}
