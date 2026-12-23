import { useCallback, useEffect, useState, type ChangeEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Avatar } from "../components/Avatar.tsx";
import { api, type Profile, type Rating, type Role } from "../lib/api.ts";
import { useAuth } from "../lib/auth.tsx";
import { errorMessage } from "../lib/errors.ts";
import { uploadableImage } from "../lib/photos.ts";
import { formatMonthYear, formatNumber } from "../lib/format.ts";

const ROLES: Role[] = ["owner", "renter"];

function StatCard({
  label,
  value,
  hint,
  to,
}: {
  label: string;
  value: string;
  hint?: string;
  to?: string;
}) {
  const body = (
    <>
      <strong>{value}</strong>
      <span>{label}</span>
      {hint ? <small>{hint}</small> : null}
    </>
  );
  return to ? (
    <Link className="stat-card" to={to}>
      {body}
    </Link>
  ) : (
    <article className="stat-card">{body}</article>
  );
}

function RatingStat({ profile, role }: { profile: Profile; role: Role }) {
  const { t } = useTranslation();
  const rating: Rating | null = profile.ratings[role];
  return (
    <StatCard
      label={role === "owner" ? t("profile.asOwner") : t("profile.asRenter")}
      value={rating ? `${formatNumber(rating.average, 1)} ★` : "—"}
      hint={rating ? t("profile.reviewCount", { count: rating.count }) : t("profile.noRating")}
      to={rating ? `/reviews/${profile.id}?role=${role}` : undefined}
    />
  );
}

export function ProfilePage() {
  const { id } = useParams();
  return <ProfileView userId={Number(id)} />;
}

export function ProfileView({ userId }: { userId: number }) {
  const { t } = useTranslation();
  const { user, updateProfile, uploadAvatar, deleteAvatar } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [saving, setSaving] = useState(false);
  const isMe = user?.id === userId;

  const load = useCallback(async () => {
    try {
      setError(null);
      const result = await api.profile(userId);
      setProfile(result.profile);
    } catch (err) {
      setError(errorMessage(err, t));
    }
  }, [userId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await updateProfile({ displayName, bio });
      setEditing(false);
      await load();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setSaving(false);
    }
  }

  async function onAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      await uploadAvatar(await uploadableImage(file));
      await load();
    } catch (err) {
      setError(errorMessage(err, t));
    }
  }

  if (!profile) {
    return (
      <div className="page narrow">
        {error ? <p className="error">{error}</p> : <p className="muted">…</p>}
      </div>
    );
  }

  return (
    <div className="page narrow">
      {isMe ? (
        <header className="page-intro">
          <p className="page-kicker">{t("tabs.account")}</p>
          <h1>{t("profile.yourProfile")}</h1>
        </header>
      ) : null}
      <section className="profile-card">
        <div className="profile-card-photo">
          <Avatar name={profile.displayName} uri={profile.avatarUrl} size={96} />
          {isMe ? (
            <label className="photo-edit" title={t("profile.changePhoto")}>
              <input type="file" accept="image/*" hidden onChange={(e) => void onAvatar(e)} />
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
                <path
                  fill="currentColor"
                  d="M9 4h6l1.2 1.6H20a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7.6a2 2 0 0 1 2-2h3.8Zm3 4.5A4.5 4.5 0 1 0 16.5 13 4.5 4.5 0 0 0 12 8.5Z"
                />
              </svg>
              <span className="sr-only">{t("profile.changePhoto")}</span>
            </label>
          ) : null}
        </div>
        <div className="profile-card-body">
          {editing ? (
            <div className="editor">
              <label>
                {t("profile.displayName")}
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={t("profile.displayName")}
                  maxLength={50}
                />
              </label>
              <label>
                {t("profile.bio")}
                <textarea value={bio} onChange={(e) => setBio(e.target.value)} placeholder={t("profile.bio")} maxLength={300} />
              </label>
              <div className="cta-row">
                <button type="button" className="btn ghost" onClick={() => setEditing(false)}>
                  {t("rental.cancel")}
                </button>
                <button type="button" className="btn primary" disabled={saving} onClick={() => void save()}>
                  {t("profile.save")}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="profile-card-top">
                <div>
                  {isMe ? <h2>{profile.displayName}</h2> : <h1>{profile.displayName}</h1>}
                  <p className="muted">
                    @{profile.username} · {t("profile.memberSince", { date: formatMonthYear(profile.memberSince) })}
                  </p>
                </div>
                {isMe ? (
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => {
                      setDisplayName(profile.displayName);
                      setBio(profile.bio);
                      setEditing(true);
                    }}
                  >
                    {t("profile.edit")}
                  </button>
                ) : null}
              </div>
              {profile.bio ? <p className="profile-bio">{profile.bio}</p> : null}
              {isMe && profile.avatarUrl ? (
                <button type="button" className="text-btn danger" onClick={() => void deleteAvatar().then(load)}>
                  {t("profile.removePhoto")}
                </button>
              ) : null}
            </>
          )}
        </div>
      </section>
      {error ? <p className="error">{error}</p> : null}
      <div className="stats">
        <StatCard
          label={t("profile.listings")}
          value={formatNumber(profile.spotCount)}
          hint={t("profile.spots", { count: profile.spotCount })}
          to={`/profile/${profile.id}/spots`}
        />
        {ROLES.map((role) => (
          <RatingStat key={role} profile={profile} role={role} />
        ))}
      </div>
    </div>
  );
}
