import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AvailabilityCalendar } from "../components/AvailabilityCalendar.tsx";
import { api, type Spot, type SpotType } from "../lib/api.ts";
import { useAuth } from "../lib/auth.tsx";
import { errorMessage } from "../lib/errors.ts";
import { uploadableImage } from "../lib/photos.ts";

const SPOT_TYPES: SpotType[] = ["garage", "underground", "driveway", "courtyard", "outdoor"];
const MAX_PHOTOS = 10;

type DraftPhoto =
  | { key: string; kind: "remote"; id: number; url: string }
  | { key: string; kind: "local"; file: File; url: string };

function parseAmount(value: string) {
  const trimmed = value.trim().replace(",", ".");
  if (!trimmed) return null;
  const number = Number(trimmed);
  return Number.isFinite(number) ? number : NaN;
}

function amountText(value: number | null) {
  return value == null ? "" : String(value);
}

export function EditSpotPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { id } = useParams();
  const spotId = Number(id);
  const { token } = useAuth();
  const [spot, setSpot] = useState<Spot | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [pricePerHour, setPricePerHour] = useState("");
  const [pricePerDay, setPricePerDay] = useState("");
  const [spotType, setSpotType] = useState<SpotType>("garage");
  const [isCovered, setIsCovered] = useState(false);
  const [hasEvCharging, setHasEvCharging] = useState(false);
  const [maxHeight, setMaxHeight] = useState("");
  const [photos, setPhotos] = useState<DraftPhoto[]>([]);
  const [removedIds, setRemovedIds] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const photosRef = useRef(photos);
  photosRef.current = photos;

  useEffect(() => {
    if (!spotId) return;
    api
      .spot(spotId)
      .then((result) => {
        const next = result.spot;
        setSpot(next);
        setTitle(next.title);
        setDescription(next.description);
        setPricePerHour(amountText(next.pricePerHour));
        setPricePerDay(amountText(next.pricePerDay));
        setSpotType(next.spotType);
        setIsCovered(next.isCovered);
        setHasEvCharging(next.hasEvCharging);
        setMaxHeight(amountText(next.maxHeightM));
        setPhotos(next.photos.map((photo) => ({ key: `remote-${photo.id}`, kind: "remote", id: photo.id, url: photo.url })));
      })
      .catch((err) => setError(errorMessage(err, t)));
  }, [spotId, t]);

  useEffect(() => {
    return () => {
      for (const photo of photosRef.current) {
        if (photo.kind === "local") URL.revokeObjectURL(photo.url);
      }
    };
  }, []);

  function changePhotos(next: DraftPhoto[]) {
    for (const photo of photos) {
      if (photo.kind === "local" && !next.some((item) => item.key === photo.key)) {
        URL.revokeObjectURL(photo.url);
      }
    }
    const kept = new Set(next.filter((photo) => photo.kind === "remote").map((photo) => photo.id));
    setRemovedIds((current) => [
      ...current,
      ...photos
        .filter((photo): photo is DraftPhoto & { kind: "remote" } => photo.kind === "remote" && !kept.has(photo.id))
        .map((photo) => photo.id),
    ]);
    setPhotos(next);
  }

  async function addFiles(list: FileList | null) {
    if (!list) return;
    const remaining = MAX_PHOTOS - photos.length;
    const chosen = await Promise.all([...list].slice(0, remaining).map(uploadableImage));
    changePhotos([
      ...photos,
      ...chosen.map((file) => ({
        key: `local-${file.name}-${file.lastModified}-${file.size}`,
        kind: "local" as const,
        file,
        url: URL.createObjectURL(file),
      })),
    ]);
  }

  function movePhoto(index: number, direction: -1 | 1) {
    const next = index + direction;
    if (next < 0 || next >= photos.length) return;
    const copy = [...photos];
    const [item] = copy.splice(index, 1);
    copy.splice(next, 0, item);
    setPhotos(copy);
  }

  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    if (!confirmOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setConfirmOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmOpen]);

  function readDraft() {
    const hour = parseAmount(pricePerHour);
    const day = parseAmount(pricePerDay);
    const height = parseAmount(maxHeight);
    if (!title.trim()) {
      setError(t("errors.SPOT_TITLE_ADDRESS_REQUIRED"));
      return null;
    }
    if ((hour !== null && !(hour > 0)) || (day !== null && !(day > 0))) {
      setError(t("errors.SPOT_PRICE_INVALID"));
      return null;
    }
    if (hour === null && day === null) {
      setError(t("errors.SPOT_PRICE_REQUIRED"));
      return null;
    }
    if (height !== null && !(height > 0)) {
      setError(t("errors.SPOT_HEIGHT_INVALID"));
      return null;
    }
    setError(null);
    return { hour, day, height };
  }

  function onSave(event: FormEvent) {
    event.preventDefault();
    if (!token || !spot || !readDraft()) return;
    setConfirmOpen(true);
  }

  async function performSave() {
    if (!token || !spot) return;
    const draft = readDraft();
    if (!draft) {
      setConfirmOpen(false);
      return;
    }
    const { hour, day, height } = draft;
    try {
      setBusy(true);
      setError(null);
      await api.updateSpot(token, spot.id, {
        title: title.trim(),
        description: description.trim(),
        address: spot.address,
        postalCode: spot.postalCode,
        city: spot.city,
        countryCode: spot.countryCode,
        lat: spot.lat,
        lng: spot.lng,
        pricePerHour: hour,
        pricePerDay: day,
        spotType,
        isCovered,
        hasEvCharging,
        maxHeightM: height,
        availability: spot.availability,
      });
      for (const photoId of removedIds) {
        await api.deletePhoto(token, spot.id, photoId);
      }
      const uploaded: number[] = [];
      for (const photo of photos) {
        if (photo.kind === "local") {
          uploaded.push((await api.uploadPhoto(token, spot.id, photo.file)).photo.id);
        }
      }
      let uploadIndex = 0;
      const order = photos.map((photo) => (photo.kind === "remote" ? photo.id : uploaded[uploadIndex++]));
      if (order.length) {
        await api.orderPhotos(token, spot.id, order);
      }
      navigate("/bookings");
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  if (!spot && !error) {
    return (
      <div className="page narrow">
        <p className="muted">…</p>
      </div>
    );
  }

  return (
    <div className="page narrow">
      <Link to="/bookings" className="text-btn">
        ← {t("tabs.bookings")}
      </Link>
      <h1>{t("nav.editOffer")}</h1>
      {spot ? <p className="muted">{spot.address}</p> : null}
      {error ? <p className="error">{error}</p> : null}
      {spot ? (
        <form className="editor spot-editor" onSubmit={(event) => void onSave(event)}>
          <label>
            {t("offer.title")}
            <input value={title} onChange={(e) => setTitle(e.target.value)} required />
          </label>
          <label>
            {t("offer.description")}
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} />
          </label>

          <fieldset className="editor-block">
            <legend>{t("offer.sectionPrice")}</legend>
            <div className="rate-fields">
              <label>
                {t("offer.unitHour")}
                <input
                  inputMode="decimal"
                  value={pricePerHour}
                  onChange={(e) => setPricePerHour(e.target.value)}
                  placeholder={spot.currency}
                />
              </label>
              <label>
                {t("offer.unitDay")}
                <input
                  inputMode="decimal"
                  value={pricePerDay}
                  onChange={(e) => setPricePerDay(e.target.value)}
                  placeholder={spot.currency}
                />
              </label>
            </div>
          </fieldset>

          <fieldset className="editor-block">
            <legend>{t("offer.sectionDetails")}</legend>
            <div className="chip-row">
              {SPOT_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  className={spotType === type ? "chip active" : "chip"}
                  onClick={() => setSpotType(type)}
                >
                  {t(`spotType.${type}`)}
                </button>
              ))}
            </div>
            <label className="toggle-row">
              <input type="checkbox" checked={isCovered} onChange={(e) => setIsCovered(e.target.checked)} />
              {t("offer.covered")}
            </label>
            <label className="toggle-row">
              <input type="checkbox" checked={hasEvCharging} onChange={(e) => setHasEvCharging(e.target.checked)} />
              {t("offer.evCharging")}
            </label>
            <label>
              {t("offer.maxHeight")}
              <input inputMode="decimal" value={maxHeight} onChange={(e) => setMaxHeight(e.target.value)} />
            </label>
          </fieldset>

          <fieldset className="editor-block">
            <legend>{t("offer.availability")}</legend>
            <AvailabilityCalendar token={token} spotId={spot.id} />
          </fieldset>

          <fieldset className="editor-block">
            <legend>{t("offer.sectionPhotos")}</legend>
            <p className="field-hint">{t("offer.photosHint", { count: MAX_PHOTOS })}</p>
            <div className="spot-photos">
              {photos.map((photo, index) => (
                <div key={photo.key} className="spot-photo-card">
                  <img src={photo.url} alt="" />
                  {index === 0 ? <span className="spot-photo-cover">{t("offer.cover")}</span> : null}
                  <button
                    type="button"
                    className="spot-photo-remove"
                    aria-label={t("offer.removePhoto")}
                    onClick={() => changePhotos(photos.filter((item) => item.key !== photo.key))}
                  >
                    ×
                  </button>
                  <div className="spot-photo-moves">
                    <button type="button" disabled={index === 0} onClick={() => movePhoto(index, -1)}>
                      ←
                    </button>
                    <button type="button" disabled={index === photos.length - 1} onClick={() => movePhoto(index, 1)}>
                      →
                    </button>
                  </div>
                </div>
              ))}
              {photos.length < MAX_PHOTOS ? (
                <label className="spot-photo-add">
                  <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" multiple hidden onChange={(e) => {
                    addFiles(e.target.files);
                    e.target.value = "";
                  }} />
                  {t("offer.addPhotos")}
                </label>
              ) : null}
            </div>
          </fieldset>

          <button type="submit" className="btn primary" disabled={busy}>
            {t("offer.save")}
          </button>
        </form>
      ) : null}
      {confirmOpen
        ? createPortal(
        <div className="dialog-backdrop" onClick={() => setConfirmOpen(false)}>
          <div
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="save-confirm-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="save-confirm-title">{t("offer.confirmSaveTitle")}</h2>
            <p className="muted">{t("offer.confirmSaveBody")}</p>
            <div className="cta-row">
              <button type="button" className="btn ghost" onClick={() => setConfirmOpen(false)}>
                {t("dates.cancel")}
              </button>
              <button type="button" className="btn primary" disabled={busy} onClick={() => void performSave()}>
                {t("offer.save")}
              </button>
            </div>
          </div>
        </div>,
            document.body,
          )
        : null}
    </div>
  );
}
