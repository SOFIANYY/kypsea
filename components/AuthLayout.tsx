import { forwardRef, useState, type ReactNode } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputInstance,
  type TextInputProps,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export const GREEN = "#0F3D2E";
export const CREAM = "#F4EFE6";
const MUTED = "#6B6458";

/** Full-screen, vertically centered layout shared by the sign-in and sign-up screens. */
export function AuthLayout({
  title,
  subtitle,
  onClose,
  children,
}: {
  title?: string;
  subtitle: string;
  onClose?: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      {onClose ? (
        <Pressable
          style={[styles.close, { top: insets.top + 8 }]}
          onPress={onClose}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={t("map.close")}
        >
          <Ionicons name="close" size={26} color={GREEN} />
        </Pressable>
      ) : null}
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 48 }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.brand}>
          <Image source={require("../assets/logo-green.png")} style={styles.wordmark} accessibilityLabel="Kypsea" />
          {title ? <Text style={styles.title}>{title}</Text> : null}
          <Text style={styles.subtitle}>{subtitle}</Text>
        </View>
        <View style={styles.form}>{children}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

type FieldProps = TextInputProps & { icon: keyof typeof Ionicons.glyphMap; secret?: boolean };

export const AuthField = forwardRef<TextInputInstance, FieldProps>(function AuthField({ icon, secret, style, ...props }, ref) {
  const { t } = useTranslation();
  const [hidden, setHidden] = useState(true);
  return (
    <View style={styles.field}>
      <Ionicons name={icon} size={20} color={MUTED} />
      <TextInput
        ref={ref}
        style={[styles.input, style]}
        placeholderTextColor="#9A9184"
        secureTextEntry={secret && hidden}
        {...props}
      />
      {secret ? (
        <Pressable
          onPress={() => setHidden((value) => !value)}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={hidden ? t("auth.showPassword") : t("auth.hidePassword")}
        >
          <Ionicons name={hidden ? "eye-outline" : "eye-off-outline"} size={20} color={MUTED} />
        </Pressable>
      ) : null}
    </View>
  );
});

export function AuthLink({ prompt, action, onPress }: { prompt: string; action: string; onPress: () => void }) {
  return (
    <Pressable style={styles.linkRow} onPress={onPress} hitSlop={8} accessibilityRole="link">
      <Text style={styles.linkPrompt}>{prompt} </Text>
      <Text style={styles.link}>{action}</Text>
    </Pressable>
  );
}

export const authStyles = StyleSheet.create({
  error: { color: "#A33B2B", textAlign: "center" },
  note: { color: MUTED, textAlign: "center" },
  link: { color: GREEN, fontWeight: "700", textAlign: "center" },
  cta: {
    backgroundColor: GREEN,
    borderRadius: 14,
    minHeight: 54,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
  },
  ctaText: { color: CREAM, fontWeight: "800", fontSize: 16 },
});

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: CREAM },
  close: { position: "absolute", left: 16, zIndex: 1 },
  content: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 28, paddingBottom: 32 },
  brand: { alignItems: "center", gap: 8, marginBottom: 32 },
  wordmark: { width: 220, height: 56, resizeMode: "contain", marginBottom: 8 },
  title: { fontSize: 28, fontWeight: "800", color: GREEN, textAlign: "center" },
  subtitle: { fontSize: 15, color: MUTED, textAlign: "center", lineHeight: 21, maxWidth: 300 },
  form: { gap: 12, width: "100%", maxWidth: 420, alignSelf: "center" },
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#fff",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#DDD4C6",
    paddingHorizontal: 14,
    minHeight: 54,
  },
  input: { flex: 1, fontSize: 16, color: "#1B1B1B", paddingVertical: 14 },
  linkRow: { flexDirection: "row", justifyContent: "center", flexWrap: "wrap", marginTop: 14 },
  linkPrompt: { color: MUTED },
  link: { color: GREEN, fontWeight: "700", textDecorationLine: "underline" },
});
