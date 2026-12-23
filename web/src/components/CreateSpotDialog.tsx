import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { api, type PlaceSuggestion, type SpotType } from "../lib/api.ts";
import { useAuth } from "../lib/auth.tsx";
import { errorMessage } from "../lib/errors.ts";
import { uploadableImage } from "../lib/photos.ts";

const SPOT_TYPES: SpotType[] = ["garage", "underground", "driveway", "courtyard", "outdoor"];
const MAX_PHOTOS = 10;

type DraftPhoto = { key: string; file: File; url: string };

function compactPlace(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function matchesTypedAddress(query: string, place: PlaceSuggestion) {
  const typed = compactPlace(query);
  const found = compactPlace(place.address || place.label);
  return typed.length >= 10 && found.length >= 10 && (typed.includes(found) || found.includes(typed));
}

function parseAmount(value: string) {
  const trimmed = value.trim().replace(",", ".");
  if (!trimmed) return null;
  const number = Number(trimmed);
  return Number.isFinite(number) ? number : NaN;
}

export function CreateSpotDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { token } = useAuth();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [addressQuery, setAddressQuery] = useState("");
  const [address, setAddress] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [city, setCity] = useState("");
  const [countryCode, setCountryCode] = useState("FR");
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [pricePerHour, setPricePerHour] = useState("");
  const [pricePerDay, setPricePerDay] = useState("");
  const [spotType, setSpotType] = useState<SpotType>("outdoor");
  const [isCovered, setIsCovered] = useState(false);
  const [hasEvCharging, setHasEvCharging] = useState(false);
  const [maxHeight, setMaxHeight] = useState("");
  const [photos, setPhotos] = useState<DraftPhoto[]>([]);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [placeOpen, setPlaceOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const photosRef = useRef(photos);
  photosRef.current = photos;

  useEffect(() => {
    if (!open) return;
    for (const photo of photosRef.current) URL.revokeObjectURL(photo.url);
    setTitle("");
    setDescription("");
    setAddressQuery("");
    setAddress("");
    setPostalCode("");
    setCity("");
    setCountryCode("FR");
    setLat(null);
    setLng(null);
    setPricePerHour("");
    setPricePerDay("");
    setSpotType("outdoor");
    setIsCovered(false);
    setHasEvCharging(false);
    setMaxHeight("");
    setPhotos([]);
    setSuggestions([]);
    setError(null);
    setBusy(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  useEffect(() => {
    if (!open) return;
    return () => {
      for (const photo of photosRef.current) URL.revokeObjectURL(photo.url);
    };
  }, [open]);

  useEffect(() => {
    const trimmed = addressQuery.trim();
    if (!open || trimmed.length < 2) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(() => {
      api
        .places(trimmed, i18n.language)
        .then((result) => {
          const places = result.places;
          setSuggestions(places);
          const match = places.find((place) => matchesTypedAddress(trimmed, place));
          if (!match) return;
          setAddress(match.address || match.label);
          setPostalCode(match.postalCode || "");
          setCity(match.city || "");
          if (match.countryCode) setCountryCode(match.countryCode);
          setLat(match.latitude);
          setLng(match.longitude);
        })
        .catch(() => setSuggestions([]));
    }, 280);
    return () => clearTimeout(timer);
  }, [addressQuery, i18n.language, open]);

  function pickPlace(place: PlaceSuggestion) {
    setAddress(place.address || place.label);
    setAddressQuery(place.address || place.label);
    setPostalCode(place.postalCode || "");
    setCity(place.city || "");
    if (place.countryCode) setCountryCode(place.countryCode);
    setLat(place.latitude);
    setLng(place.longitude);
    setSuggestions([]);
    setPlaceOpen(false);
  }

  async function addFiles(list: FileList | null) {
    if (!list) return;
    const remaining = MAX_PHOTOS - photos.length;
    const chosen = await Promise.all([...list].slice(0, remaining).map(uploadableImage));
    setPhotos((current) => [
      ...current,
      ...chosen.map((file) => ({
        key: `local-${file.name}-${file.lastModified}-${file.size}`,
        file,
        url: URL.createObjectURL(file),
      })),
    ]);
  }

  function removePhoto(key: string) {
    setPhotos((current) => {
      const target = current.find((photo) => photo.key === key);
      if (target) URL.revokeObjectURL(target.url);
      return current.filter((photo) => photo.key !== key);
    });
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!token) return;
    const hour = parseAmount(pricePerHour);
    const day = parseAmount(pricePerDay);
    const height = parseAmount(maxHeight);
    if (!title.trim() || !address.trim()) {
      setError(t("errors.SPOT_TITLE_ADDRESS_REQUIRED"));
      return;
    }
    if (lat == null || lng == null) {
      setError(t("errors.SPOT_LOCATION_REQUIRED"));
      return;
    }
    if ((hour !== null && !(hour > 0)) || (day !== null && !(day > 0))) {
      setError(t("errors.SPOT_PRICE_INVALID"));
      return;
    }
    if (hour === null && day === null) {
      setError(t("errors.SPOT_PRICE_REQUIRED"));
      return;
    }
    if (height !== null && !(height > 0)) {
      setError(t("errors.SPOT_HEIGHT_INVALID"));
      return;
    }
    try {
      setBusy(true);
      setError(null);
      const { spot } = await api.createSpot(token, {
        title: title.trim(),
        description: description.trim(),
        address: address.trim(),
        postalCode: postalCode.trim(),
        city: city.trim(),
        countryCode: countryCode.trim().toUpperCase() || "FR",
        lat,
        lng,
        pricePerHour: hour,
        pricePerDay: day,
        spotType,
        isCovered,
        hasEvCharging,
        maxHeightM: height,
        availability: "",
      });
      const uploaded: number[] = [];
      for (const photo of photos) {
        uploaded.push((await api.uploadPhoto(token, spot.id, photo.file)).photo.id);
      }
      if (uploaded.length) await api.orderPhotos(token, spot.id, uploaded);
      onCreated();
      onClose();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;

  return createPortal(
    <div className="dialog-backdrop" onClick={() => !busy && onClose()}>
      <div
        className="dialog create-spot-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-spot-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="create-spot-head">
          <h2 id="create-spot-title">{t("map.addSpot")}</h2>
          <button type="button" className="icon-btn" onClick={onClose} disabled={busy} aria-label={t("map.close")}>
            ×
          </button>
        </header>
        {error ? <p className="error">{error}</p> : null}
        <form className="editor spot-editor create-spot-form" onSubmit={(event) => void onSubmit(event)}>
          <label>
            {t("offer.title")}
            <input value={title} onChange={(e) => setTitle(e.target.value)} required />
          </label>
          <label>
            {t("offer.description")}
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
          </label>

          <fieldset className="editor-block">
            <legend>{t("offer.sectionLocation")}</legend>
            <div className="place-search">
              <label>
                {t("offer.address")}
                <input
                  value={addressQuery}
                  onChange={(e) => {
                    setAddressQuery(e.target.value);
                    setAddress(e.target.value);
                    setLat(null);
                    setLng(null);
                  }}
                  onFocus={() => setPlaceOpen(true)}
                  onBlur={() => window.setTimeout(() => setPlaceOpen(false), 120)}
                  placeholder={t("search.placePlaceholder")}
                  required
                />
              </label>
              {placeOpen && suggestions.length > 0 ? (
                <ul className="suggestions">
                  {suggestions.map((place) => (
                    <li key={place.id}>
                      <button type="button" onClick={() => pickPlace(place)}>
                        <strong>{place.label}</strong>
                        <span>{place.sublabel}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            <div className="rate-fields">
              <label>
                {t("offer.postalCode")}
                <input value={postalCode} onChange={(e) => setPostalCode(e.target.value)} />
              </label>
              <label>
                {t("offer.city")}
                <input value={city} onChange={(e) => setCity(e.target.value)} />
              </label>
            </div>
            {lat != null && lng != null ? (
              <p className="field-hint muted">
                {lat.toFixed(5)}, {lng.toFixed(5)}
              </p>
            ) : (
              <p className="field-hint muted">{t("offer.pickPlaceHint")}</p>
            )}
          </fieldset>

          <fieldset className="editor-block">
            <legend>{t("offer.sectionPrice")}</legend>
            <div className="rate-fields">
              <label>
                {t("offer.unitHour")}
                <input inputMode="decimal" value={pricePerHour} onChange={(e) => setPricePerHour(e.target.value)} />
              </label>
              <label>
                {t("offer.unitDay")}
                <input inputMode="decimal" value={pricePerDay} onChange={(e) => setPricePerDay(e.target.value)} />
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
                    onClick={() => removePhoto(photo.key)}
                  >
                    ×
                  </button>
                </div>
              ))}
              {photos.length < MAX_PHOTOS ? (
                <label className="spot-photo-add">
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
                    multiple
                    hidden
                    onChange={(e) => {
                      void addFiles(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  {t("offer.addPhotos")}
                </label>
              ) : null}
            </div>
          </fieldset>

          <div className="cta-row">
            <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>
              {t("dates.cancel")}
            </button>
            <button type="submit" className="btn primary" disabled={busy}>
              {t("offer.publish")}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
