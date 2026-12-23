import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { api, type Rental } from "../lib/api.ts";
import { useAuth } from "../lib/auth.tsx";
import { errorMessage } from "../lib/errors.ts";
import { uploadableImage } from "../lib/photos.ts";

const MAX_PHOTOS = 3;

export function ReviewDialog({
  rental,
  onClose,
  onDone,
}: {
  rental: Rental;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const { token } = useAuth();
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      await api.review(token, rental.id, { rating, comment, photos });
      onDone();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <form
        className="dialog"
        onClick={(event) => event.stopPropagation()}
        onSubmit={onSubmit}
      >
        <h2>{t("nav.review")}</h2>
        <p className="muted">{rental.otherName}</p>
        <div className="stars">
          {[1, 2, 3, 4, 5].map((value) => (
            <button key={value} type="button" className={value <= rating ? "star on" : "star"} onClick={() => setRating(value)}>
              ★
            </button>
          ))}
        </div>
        <label>
          {t("review.comment")}
          <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={4} />
        </label>
        <label>
          {t("review.photosHint", { count: MAX_PHOTOS })}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
            multiple
            onChange={(e) => {
              const list = Array.from(e.target.files ?? []).slice(0, MAX_PHOTOS);
              void Promise.all(list.map(uploadableImage)).then(setPhotos);
            }}
          />
        </label>
        {error ? <p className="error">{error}</p> : null}
        <div className="cta-row">
          <button type="button" className="btn ghost" onClick={onClose}>
            {t("dates.cancel")}
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {t("review.send")}
          </button>
        </div>
      </form>
    </div>
  );
}
