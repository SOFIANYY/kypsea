import { useEffect, useState } from "react";
import * as ScreenCapture from "expo-screen-capture";
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { errorMessage } from "../../lib/errors";

const GREEN = "#0F3D2E";
const CREAM = "#F4EFE6";
const MUTED = "#6B6458";
const BORDER = "#E6DED1";

export default function PayoutSettingsScreen() {
  const { t } = useTranslation();
  const { token } = useAuth();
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
  const [confirmed, setConfirmed] = useState(false);

  ScreenCapture.usePreventScreenCapture("payout");

  useEffect(() => {
    ScreenCapture.enableAppSwitcherProtectionAsync(1).catch(() => {});
    return () => {
      ScreenCapture.disableAppSwitcherProtectionAsync().catch(() => {});
    };
  }, []);

  useEffect(() => {
    if (!token) return;
    api.payout(token).then((result) => {
      setReady(result.ready);
      setTestMode(result.testMode);
    }).catch(() => {});
  }, [token]);

  async function save() {
    if (!token || !firstName.trim() || !lastName.trim() || !iban.trim()) {
      setError(t("errors.PAYOUT_FIELDS_REQUIRED"));
      return;
    }
    const [year, month, day] = birthDate.split("-").map(Number);
    if (!testMode && (!phone.trim() || !address.trim() || !city.trim() || !postalCode.trim() || !year || !termsAccepted)) {
      setError(t(termsAccepted ? "errors.PAYOUT_IDENTITY_REQUIRED" : "errors.PAYOUT_TERMS_REQUIRED"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.savePayout(token, {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        iban,
        phone: phone.trim(),
        birthYear: year,
        birthMonth: month,
        birthDay: day,
        address: address.trim(),
        city: city.trim(),
        postalCode: postalCode.trim(),
        termsAccepted: testMode || termsAccepted,
      });
      if (!result.ready) {
        setError(t("errors.PAYOUT_INCOMPLETE"));
        return;
      }
      setReady(true);
      setConfirmed(true);
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Text style={styles.hint}>{t("payout.hint")}</Text>
      {ready ? <Text style={styles.ready}>{t("payout.ready")}</Text> : null}
      <TextInput
        style={styles.input}
        placeholder={t("payout.firstName")}
        value={firstName}
        onChangeText={setFirstName}
        autoComplete="given-name"
        maxLength={50}
      />
      <TextInput
        style={styles.input}
        placeholder={t("payout.lastName")}
        value={lastName}
        onChangeText={setLastName}
        autoComplete="family-name"
        maxLength={50}
      />
      <TextInput
        style={styles.input}
        placeholder={t("payout.iban")}
        value={iban}
        onChangeText={setIban}
        autoCapitalize="characters"
        autoCorrect={false}
      />
      <Text style={styles.hint}>{t("payout.testHint")}</Text>
      {testMode ? null : (
        <>
          <TextInput style={styles.input} placeholder={t("payout.phone")} value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" />
          <TextInput style={styles.input} placeholder={t("payout.birthDate")} value={birthDate} onChangeText={setBirthDate} autoComplete="birthdate-full" />
          <TextInput style={styles.input} placeholder={t("payout.address")} value={address} onChangeText={setAddress} autoComplete="street-address" />
          <TextInput style={styles.input} placeholder={t("payout.postalCode")} value={postalCode} onChangeText={setPostalCode} autoComplete="postal-code" />
          <TextInput style={styles.input} placeholder={t("payout.city")} value={city} onChangeText={setCity} autoComplete="postal-address-locality" />
          <Pressable style={styles.terms} onPress={() => setTermsAccepted((value) => !value)}>
            <View style={[styles.box, termsAccepted && styles.boxOn]} />
            <Text style={styles.hint}>{t("payout.agreement")}</Text>
          </Pressable>
        </>
      )}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Text style={styles.hint}>
        {t("payout.agreement")}{" "}
        <Text style={styles.link} onPress={() => void Linking.openURL("https://stripe.com/connect-account/legal")}>
          {t("payout.stripeAgreement")}
        </Text>
        .
      </Text>
      <Pressable style={[styles.button, busy && styles.busy]} onPress={() => void save()} disabled={busy}>
        {busy ? <ActivityIndicator color={CREAM} /> : <Text style={styles.buttonText}>{t("payout.save")}</Text>}
      </Pressable>

      <Modal visible={confirmed} transparent animationType="fade" onRequestClose={() => setConfirmed(false)}>
        <View style={styles.backdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setConfirmed(false)} />
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t("payout.saved")}</Text>
            <Text style={styles.hint}>{t("payout.ready")}</Text>
            <Pressable style={styles.button} onPress={() => setConfirmed(false)}>
              <Text style={styles.buttonText}>{t("map.close")}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 16, gap: 12, paddingBottom: 40 },
  hint: { color: MUTED, lineHeight: 18 },
  ready: { color: GREEN, fontWeight: "700" },
  input: {
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: BORDER,
    color: "#1B1B1B",
  },
  error: { color: "#A33B2B" },
  terms: { flexDirection: "row", alignItems: "center", gap: 10 },
  box: { width: 18, height: 18, borderRadius: 4, borderWidth: 1, borderColor: BORDER, backgroundColor: "#fff" },
  boxOn: { backgroundColor: GREEN, borderColor: GREEN },
  link: { color: GREEN, fontWeight: "700", textDecorationLine: "underline" },
  button: {
    backgroundColor: GREEN,
    borderRadius: 12,
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
  },
  busy: { opacity: 0.6 },
  buttonText: { color: CREAM, fontWeight: "700" },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 61, 46, 0.35)",
    justifyContent: "center",
    padding: 28,
  },
  card: { backgroundColor: "#fff", borderRadius: 16, padding: 18, gap: 12 },
  cardTitle: { color: "#1B1B1B", fontSize: 20, fontWeight: "800" },
});
