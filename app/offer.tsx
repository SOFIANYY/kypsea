import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import MapView, { Marker, Region } from "react-native-maps";
import * as Location from "expo-location";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import countryToCurrency from "country-to-currency";
import { useTranslation } from "react-i18next";
import { AvailabilityCalendar } from "../components/AvailabilityCalendar";
import { PhotoPicker, photosFromSpot, type DraftPhoto } from "../components/PhotoPicker";
import { api, type PlaceSuggestion, type RateUnit, type SpotType } from "../lib/api";
import { dayBounds } from "../lib/calendar";
import { useAuth } from "../lib/auth";
import { errorMessage } from "../lib/errors";
import { usePlaceSuggestions } from "../lib/places";
import { currencySymbol, parseDecimal } from "../lib/format";
import { deviceRegion } from "../lib/i18n";

const PARIS: Region = {
  latitude: 48.8566,
  longitude: 2.3522,
  latitudeDelta: 0.03,
  longitudeDelta: 0.03,
};

const GREEN = "#0F3D2E";
const CREAM = "#F4EFE6";
const MUTED = "#6B6458";
const FIELD = "#F8F5EF";
const BORDER = "#E6DED1";

const SPOT_TYPES: SpotType[] = ["garage", "underground", "driveway", "courtyard", "outdoor"];
const UNITS: RateUnit[] = ["hour", "day"];

type Coordinate = { latitude: number; longitude: number };
type Rate = { unit: RateUnit; amount: string };

function otherUnit(unit: RateUnit): RateUnit {
  return unit === "hour" ? "day" : "hour";
}

function currencyFor(countryCode: string) {
  return (countryToCurrency as Record<string, string>)[countryCode] ?? null;
}

function Section({
  icon,
  title,
  children,
}: {
  icon: ComponentProps<typeof Ionicons>["name"];
  title: string;
  children: ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Ionicons name={icon} size={18} color={GREEN} />
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

export default function OfferScreen() {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const spotId = id ? Number(id) : null;
  const { token } = useAuth();
  const mapRef = useRef<MapView>(null);
  const geocodeRequest = useRef(0);
  const [title, setTitle] = useState("");
  const [address, setAddress] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [city, setCity] = useState("");
  const [countryCode, setCountryCode] = useState(deviceRegion ?? "FR");
  const [description, setDescription] = useState("");
  const [rates, setRates] = useState<Rate[]>([{ unit: "hour", amount: "" }]);
  const [spotType, setSpotType] = useState<SpotType>("garage");
  const [isCovered, setIsCovered] = useState(true);
  const [hasEvCharging, setHasEvCharging] = useState(false);
  const [maxHeight, setMaxHeight] = useState("");
  const [availability, setAvailability] = useState("");
  const [draftBlocked, setDraftBlocked] = useState<string[]>([]);
  const [pin, setPin] = useState<Coordinate>({ latitude: PARIS.latitude, longitude: PARIS.longitude });
  const [suggestPaused, setSuggestPaused] = useState(true);
  const places = usePlaceSuggestions(address, suggestPaused);
  const [photos, setPhotos] = useState<DraftPhoto[]>([]);
  const [removedPhotoIds, setRemovedPhotoIds] = useState<number[]>([]);
  const [loaded, setLoaded] = useState(!spotId);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const currency = currencyFor(countryCode);
  const symbol = currency ? currencySymbol(currency) : "";

  const placePin = useCallback(async (coordinate: Coordinate) => {
    setPin(coordinate);
    setSuggestPaused(true);
    const request = ++geocodeRequest.current;
    try {
      const [place] = await Location.reverseGeocodeAsync(coordinate);
      if (!place || request !== geocodeRequest.current) return;
      const street = [place.streetNumber, place.street].filter(Boolean).join(" ");
      setAddress(street || place.name || "");
      setPostalCode(place.postalCode ?? "");
      setCity(place.city ?? place.subregion ?? "");
      if (place.isoCountryCode) setCountryCode(place.isoCountryCode.toUpperCase());
    } catch {
      // Reverse geocoding is best effort; the owner can still type the address.
    }
  }, []);

  function pickAddress(suggestion: PlaceSuggestion) {
    setSuggestPaused(true);
    setAddress(suggestion.label);
    const coordinate = { latitude: suggestion.latitude, longitude: suggestion.longitude };
    setPin(coordinate);
    mapRef.current?.animateToRegion({ ...PARIS, ...coordinate });
    placePin(coordinate);
  }

  useLayoutEffect(() => {
    navigation.setOptions({ title: spotId ? t("nav.editOffer") : t("nav.offer") });
  }, [navigation, spotId, t]);

  useEffect(() => {
    if (!token) {
      router.replace("/login");
    }
  }, [token]);

  useEffect(() => {
    if (!spotId || !token) return;
    api
      .spot(spotId, token)
      .then(({ spot }) => {
        setTitle(spot.title);
        setDescription(spot.description);
        setAddress(spot.address);
        setPostalCode(spot.postalCode);
        setCity(spot.city);
        setCountryCode(spot.countryCode);
        const nextRates: Rate[] = [];
        if (spot.pricePerHour != null) nextRates.push({ unit: "hour", amount: String(spot.pricePerHour) });
        if (spot.pricePerDay != null) nextRates.push({ unit: "day", amount: String(spot.pricePerDay) });
        setRates(nextRates.length ? nextRates : [{ unit: "hour", amount: "" }]);
        setSpotType(spot.spotType);
        setIsCovered(spot.isCovered);
        setHasEvCharging(spot.hasEvCharging);
        setMaxHeight(spot.maxHeightM != null ? String(spot.maxHeightM) : "");
        setAvailability(spot.availability);
        setPin({ latitude: spot.lat, longitude: spot.lng });
        setPhotos(photosFromSpot(spot.photos ?? []));
        mapRef.current?.animateToRegion({ ...PARIS, latitude: spot.lat, longitude: spot.lng });
        setLoaded(true);
      })
      .catch((err) => {
        setError(errorMessage(err, t));
        setLoaded(true);
      });
  }, [spotId, t, token]);

  useEffect(() => {
    if (spotId) return;
    (async () => {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") {
        placePin(pin);
        return;
      }
      const position = await Location.getCurrentPositionAsync({});
      const coordinate = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      };
      placePin(coordinate);
      mapRef.current?.animateToRegion({ ...PARIS, ...coordinate });
    })();
  }, [spotId]);

  function updateRate(index: number, changes: Partial<Rate>) {
    setRates((current) =>
      current.map((rate, i) => {
        if (i === index) return { ...rate, ...changes };
        if (changes.unit && changes.unit === rate.unit) return { ...rate, unit: otherUnit(changes.unit) };
        return rate;
      })
    );
  }

  function amountFor(unit: RateUnit) {
    const rate = rates.find((item) => item.unit === unit);
    return rate ? parseDecimal(rate.amount) : null;
  }

  function changePhotos(next: DraftPhoto[]) {
    const kept = new Set(next.filter((photo) => photo.kind === "remote").map((photo) => photo.id));
    setRemovedPhotoIds((current) => [
      ...current,
      ...photos
        .filter((photo): photo is DraftPhoto & { kind: "remote" } => photo.kind === "remote" && !kept.has(photo.id))
        .map((photo) => photo.id),
    ]);
    setPhotos(next);
  }

  async function submit() {
    if (!token) return;
    const body = {
      title,
      address,
      postalCode,
      city,
      countryCode,
      description,
      lat: pin.latitude,
      lng: pin.longitude,
      pricePerHour: amountFor("hour"),
      pricePerDay: amountFor("day"),
      spotType,
      isCovered,
      hasEvCharging,
      maxHeightM: parseDecimal(maxHeight),
      availability,
    };
    try {
      setBusy(true);
      setError(null);
      const saved = spotId
        ? (await api.updateSpot(token, spotId, body)).spot
        : (await api.createSpot(token, body)).spot;
      if (!spotId) {
        for (const day of draftBlocked) {
          await api.toggleSpotBlock(token, saved.id, { ...dayBounds(day), blocked: true });
        }
      }
      for (const photoId of removedPhotoIds) {
        await api.deletePhoto(token, saved.id, photoId);
      }
      const uploaded: number[] = [];
      for (const photo of photos) {
        if (photo.kind === "local") {
          uploaded.push((await api.uploadPhoto(token, saved.id, photo.uri)).photo.id);
        }
      }
      let uploadIndex = 0;
      const order = photos.map((photo) => (photo.kind === "remote" ? photo.id : uploaded[uploadIndex++]));
      if (order.length) {
        await api.orderPhotos(token, saved.id, order);
      }
      router.back();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  if (!loaded) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={GREEN} />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Section icon="create-outline" title={t("offer.sectionListing")}>
        <TextInput style={styles.input} placeholder={t("offer.title")} value={title} onChangeText={setTitle} />
        <TextInput
          style={[styles.input, styles.multiline]}
          placeholder={t("offer.description")}
          multiline
          value={description}
          onChangeText={setDescription}
        />
      </Section>

      <Section icon="images-outline" title={t("offer.sectionPhotos")}>
        <PhotoPicker photos={photos} onChange={changePhotos} />
      </Section>

      <Section icon="location-outline" title={t("offer.sectionLocation")}>
        <MapView
          ref={mapRef}
          style={styles.map}
          initialRegion={PARIS}
          onPress={(event) => placePin(event.nativeEvent.coordinate)}
        >
          <Marker coordinate={pin} draggable onDragEnd={(event) => placePin(event.nativeEvent.coordinate)} />
        </MapView>
        <View style={styles.addressBox}>
          <TextInput
            style={[styles.input, styles.addressInput]}
            placeholder={t("search.placePlaceholder")}
            value={address}
            onChangeText={(text) => {
              setSuggestPaused(false);
              setAddress(text);
            }}
            autoCorrect={false}
          />
          {places.suggesting ? <ActivityIndicator size="small" color={MUTED} style={styles.addressSpinner} /> : null}
        </View>
        {places.suggestions.length > 0 ? (
          <View style={styles.suggestions}>
            {places.suggestions.map((suggestion, index) => (
              <Pressable
                key={suggestion.id}
                style={[styles.suggestion, index > 0 && styles.suggestionDivider]}
                onPress={() => pickAddress(suggestion)}
              >
                <Ionicons name="location" size={18} color={GREEN} />
                <View style={styles.suggestionTexts}>
                  <Text style={styles.suggestionLabel} numberOfLines={1}>
                    {suggestion.label}
                  </Text>
                  {suggestion.sublabel ? (
                    <Text style={styles.suggestionSub} numberOfLines={1}>
                      {suggestion.sublabel}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}
        <View style={styles.row}>
          <TextInput
            style={[styles.input, styles.rowItem]}
            placeholder={t("offer.postalCode")}
            autoCapitalize="characters"
            value={postalCode}
            onChangeText={setPostalCode}
          />
          <TextInput
            style={[styles.input, styles.rowItemWide]}
            placeholder={t("offer.city")}
            value={city}
            onChangeText={setCity}
          />
        </View>
      </Section>

      <Section icon="pricetag-outline" title={t("offer.sectionPrice")}>
        {rates.map((rate, index) => (
          <View key={index} style={styles.rateRow}>
            <View style={[styles.input, styles.amountBox]}>
              <TextInput
                style={styles.amountInput}
                placeholder={t("offer.price")}
                keyboardType="decimal-pad"
                value={rate.amount}
                onChangeText={(amount) => updateRate(index, { amount })}
              />
              {symbol ? <Text style={styles.suffix}>{symbol}</Text> : null}
            </View>
            <View style={styles.segment}>
              {UNITS.map((unit) => (
                <Pressable
                  key={unit}
                  style={[styles.segmentItem, rate.unit === unit && styles.segmentItemActive]}
                  onPress={() => updateRate(index, { unit })}
                >
                  <Text style={[styles.segmentText, rate.unit === unit && styles.segmentTextActive]}>
                    {unit === "hour" ? t("offer.unitHour") : t("offer.unitDay")}
                  </Text>
                </Pressable>
              ))}
            </View>
            {rates.length > 1 ? (
              <Pressable
                onPress={() => setRates((current) => current.filter((_, i) => i !== index))}
                accessibilityRole="button"
                accessibilityLabel={t("offer.removeRate")}
                hitSlop={8}
              >
                <Ionicons name="close-circle" size={24} color={MUTED} />
              </Pressable>
            ) : null}
          </View>
        ))}
        {rates.length < UNITS.length ? (
          <Pressable
            style={styles.addRate}
            onPress={() => setRates((current) => [...current, { unit: otherUnit(current[0].unit), amount: "" }])}
          >
            <Ionicons name="add-circle-outline" size={20} color={GREEN} />
            <Text style={styles.addRateText}>{t("offer.addRate")}</Text>
          </Pressable>
        ) : null}
      </Section>

      <Section icon="options-outline" title={t("offer.sectionDetails")}>
        <View style={styles.chips}>
          {SPOT_TYPES.map((type) => (
            <Pressable
              key={type}
              style={[styles.chip, spotType === type && styles.chipActive]}
              onPress={() => setSpotType(type)}
            >
              <Text style={[styles.chipText, spotType === type && styles.chipTextActive]}>
                {t(`spotType.${type}`)}
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.toggle}>
          <Ionicons name="umbrella-outline" size={18} color={GREEN} />
          <Text style={styles.toggleLabel}>{t("offer.covered")}</Text>
          <Switch value={isCovered} onValueChange={setIsCovered} />
        </View>
        <View style={styles.toggle}>
          <Ionicons name="flash-outline" size={18} color={GREEN} />
          <Text style={styles.toggleLabel}>{t("offer.evCharging")}</Text>
          <Switch value={hasEvCharging} onValueChange={setHasEvCharging} />
        </View>
        <TextInput
          style={styles.input}
          placeholder={t("offer.maxHeight")}
          keyboardType="decimal-pad"
          value={maxHeight}
          onChangeText={setMaxHeight}
        />
      </Section>

      <Section icon="calendar-outline" title={t("offer.availability")}>
        <AvailabilityCalendar
          token={token}
          spotId={spotId}
          draftDays={draftBlocked}
          onDraftDaysChange={setDraftBlocked}
        />
      </Section>

      {error || places.error ? <Text style={styles.error}>{error || places.error}</Text> : null}
      <Pressable style={styles.cta} onPress={submit} disabled={busy}>
        {busy ? (
          <ActivityIndicator color={CREAM} />
        ) : (
          <Text style={styles.ctaText}>{spotId ? t("offer.save") : t("offer.publish")}</Text>
        )}
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 16, gap: 20, paddingBottom: 40 },
  section: {
    backgroundColor: "#fff",
    borderRadius: 18,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: BORDER,
  },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 2 },
  sectionTitle: { color: GREEN, fontWeight: "800", fontSize: 16 },
  map: { height: 180, borderRadius: 12, overflow: "hidden" },
  addressBox: { position: "relative" },
  addressInput: { paddingRight: 36 },
  addressSpinner: { position: "absolute", right: 14, top: 16 },
  suggestions: { borderRadius: 12, borderWidth: 1, borderColor: BORDER, overflow: "hidden" },
  suggestion: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 11 },
  suggestionDivider: { borderTopWidth: 1, borderTopColor: BORDER },
  suggestionTexts: { flex: 1 },
  suggestionLabel: { color: "#1B1B1B", fontWeight: "700" },
  suggestionSub: { color: MUTED, fontSize: 12, marginTop: 1 },
  row: { flexDirection: "row", gap: 10 },
  rowItem: { flex: 1 },
  rowItemWide: { flex: 2 },
  input: {
    backgroundColor: FIELD,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: BORDER,
  },
  multiline: { minHeight: 90, textAlignVertical: "top" },
  rateRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  amountBox: { flex: 1, flexDirection: "row", alignItems: "center", paddingVertical: 0 },
  amountInput: { flex: 1, paddingVertical: 14 },
  suffix: { color: MUTED, fontWeight: "700", fontSize: 16 },
  segment: {
    flexDirection: "row",
    backgroundColor: "#E4ECDF",
    borderRadius: 12,
    padding: 3,
  },
  segmentItem: { paddingHorizontal: 14, paddingVertical: 11, borderRadius: 9 },
  segmentItemActive: { backgroundColor: GREEN },
  segmentText: { color: GREEN, fontWeight: "700" },
  segmentTextActive: { color: CREAM },
  addRate: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start" },
  addRateText: { color: GREEN, fontWeight: "700" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: GREEN,
  },
  chipActive: { backgroundColor: GREEN },
  chipText: { color: GREEN, fontWeight: "600" },
  chipTextActive: { color: CREAM },
  toggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: FIELD,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: BORDER,
  },
  toggleLabel: { flex: 1, color: "#1B1B1B", fontWeight: "600" },
  hint: { color: MUTED, fontSize: 13, lineHeight: 18 },
  error: { color: "#A33B2B" },
  cta: {
    backgroundColor: GREEN,
    borderRadius: 14,
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaText: { color: CREAM, fontWeight: "700", fontSize: 16 },
});
