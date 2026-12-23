import { useCallback, useLayoutEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router, useFocusEffect, useNavigation } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTranslation } from "react-i18next";
import { Avatar } from "./Avatar";
import { pickAvatar } from "./PhotoPicker";
import { Stars } from "./RatingBadge";
import { api, type Profile, type Rating, type Role } from "../lib/api";
import { useAuth } from "../lib/auth";
import { errorMessage } from "../lib/errors";
import { formatMonthYear, formatNumber } from "../lib/format";

const GREEN = "#0F3D2E";
const CREAM = "#F4EFE6";
const MUTED = "#6B6458";
const BORDER = "#E6DED1";
const ROLES: Role[] = ["owner", "renter"];
const ROLE_ICONS = { owner: "key-outline", renter: "car-outline" } as const;

function RatingSummary({ profile, role }: { profile: Profile; role: Role }) {
  const { t } = useTranslation();
  const rating: Rating | null = profile.ratings[role];
  return (
    <View style={styles.ratingCard}>
      <View style={styles.ratingLabel}>
        <Ionicons name={ROLE_ICONS[role]} size={15} color={GREEN} />
        <Text style={styles.ratingLabelText}>{role === "owner" ? t("profile.asOwner") : t("profile.asRenter")}</Text>
      </View>
      {rating ? (
        <>
          <View style={styles.ratingValue}>
            <Text style={styles.ratingNumber}>{formatNumber(rating.average, 1)}</Text>
            <Stars rating={rating.average} size={14} />
          </View>
          <Pressable
            onPress={() =>
              router.push(
                `/reviews/${profile.id}?role=${role}&name=${encodeURIComponent(profile.displayName)}`
              )
            }
            hitSlop={8}
            accessibilityRole="link"
          >
            <Text style={styles.reviewLink}>{t("profile.reviewCount", { count: rating.count })}</Text>
          </Pressable>
        </>
      ) : (
        <Text style={styles.noRating}>{t("profile.noRating")}</Text>
      )}
    </View>
  );
}

export function ProfileView({ userId }: { userId: number }) {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const { user, updateProfile, uploadAvatar, deleteAvatar } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [saving, setSaving] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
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

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  useLayoutEffect(() => {
    navigation.setOptions({
      title: profile?.displayName ?? t("nav.profile"),
      headerRight:
        isMe && profile && !editing
          ? () => (
              <Pressable
                style={styles.editButton}
                onPress={() => {
                  setDisplayName(profile.displayName);
                  setBio(profile.bio);
                  setEditing(true);
                }}
                accessibilityRole="button"
                accessibilityLabel={t("profile.edit")}
                hitSlop={10}
              >
                <Ionicons name="create-outline" size={22} color={CREAM} />
              </Pressable>
            )
          : undefined,
    });
  }, [navigation, profile, isMe, editing, t]);

  async function save() {
    try {
      setSaving(true);
      setError(null);
      await updateProfile({ displayName, bio });
      setEditing(false);
      await load();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setSaving(false);
    }
  }

  async function changePhoto() {
    const uri = await pickAvatar();
    if (!uri) return;
    try {
      setPhotoBusy(true);
      setError(null);
      await uploadAvatar(uri);
      await load();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setPhotoBusy(false);
    }
  }

  async function removePhoto() {
    try {
      setPhotoBusy(true);
      setError(null);
      await deleteAvatar();
      await load();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setPhotoBusy(false);
    }
  }

  if (!profile) {
    return (
      <View style={styles.center}>
        {error ? <Text style={styles.error}>{error}</Text> : <ActivityIndicator color={GREEN} />}
      </View>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.screen}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }
    >
      <View style={styles.header}>
        <View>
          <Avatar name={profile.displayName} uri={profile.avatarUrl} size={84} />
          {isMe ? (
            <Pressable
              style={styles.photoEdit}
              onPress={() => void changePhoto()}
              disabled={photoBusy}
              accessibilityRole="button"
              accessibilityLabel={t("profile.changePhoto")}
            >
              {photoBusy ? (
                <ActivityIndicator color={CREAM} size="small" />
              ) : (
                <Ionicons name="camera" size={16} color={CREAM} />
              )}
            </Pressable>
          ) : null}
        </View>
        {editing ? (
          <View style={styles.editor}>
            <TextInput
              style={styles.input}
              placeholder={t("profile.displayName")}
              value={displayName}
              onChangeText={setDisplayName}
              maxLength={50}
            />
            <TextInput
              style={[styles.input, styles.multiline]}
              placeholder={t("profile.bio")}
              value={bio}
              onChangeText={setBio}
              multiline
              maxLength={300}
            />
            <View style={styles.editorActions}>
              <Pressable style={styles.secondary} onPress={() => setEditing(false)}>
                <Text style={styles.secondaryText}>{t("rental.cancel")}</Text>
              </Pressable>  
              <Pressable style={styles.primary} onPress={save} disabled={saving}>
                {saving ? <ActivityIndicator color={CREAM} /> : <Text style={styles.primaryText}>{t("profile.save")}</Text>}
              </Pressable>
            </View>
          </View>
        ) : (
          <>
            <Text style={styles.name}>{profile.displayName}</Text>
            <Text style={styles.meta}>
              @{profile.username} · {t("profile.memberSince", { date: formatMonthYear(profile.memberSince) })}
            </Text>
            <Pressable
              style={styles.spots}
              onPress={() => router.push(`/listings/${profile.id}`)}
              accessibilityRole="button"
            >
              <Ionicons name="car-sport-outline" size={14} color={MUTED} />
              <Text style={styles.meta}>{t("profile.spots", { count: profile.spotCount })}</Text>
            </Pressable>
            {profile.bio ? <Text style={styles.bio}>{profile.bio}</Text> : null}
            {isMe && profile.avatarUrl ? (
              <Pressable onPress={() => void removePhoto()} disabled={photoBusy}>
                <Text style={styles.removePhoto}>{t("profile.removePhoto")}</Text>
              </Pressable>
            ) : null}
          </>
        )}
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={styles.ratings}>
        {ROLES.map((role) => (
          <RatingSummary key={role} profile={profile} role={role} />
        ))}
      </View>

      {isMe && !editing ? (
        <Pressable
          style={styles.settingsRow}
          onPress={() => router.push("/settings")}
          accessibilityRole="button"
        >
          <Ionicons name="settings-outline" size={20} color={GREEN} />
          <Text style={styles.settingsLabel}>{t("menu.settings")}</Text>
          <Ionicons name="chevron-forward" size={18} color={MUTED} />
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  editButton: { marginRight: 16 },
  screen: { padding: 16, gap: 16, paddingBottom: 40 },
  header: { alignItems: "center", gap: 6, paddingTop: 8 },
  photoEdit: {
    position: "absolute",
    right: -4,
    bottom: -4,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: GREEN,
    alignItems: "center",
    justifyContent: "center",
  },
  removePhoto: { color: "#A33B2B", fontWeight: "700", marginTop: 4 },
  name: { fontSize: 22, fontWeight: "800", color: "#1B1B1B", marginTop: 6 },
  meta: { color: MUTED },
  spots: { flexDirection: "row", alignItems: "center", gap: 4 },
  bio: { color: "#1B1B1B", textAlign: "center", lineHeight: 20, marginTop: 4 },
  editor: { alignSelf: "stretch", gap: 10, marginTop: 8 },
  editorActions: { flexDirection: "row", gap: 10 },
  input: {
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: BORDER,
  },
  multiline: { minHeight: 80, textAlignVertical: "top" },
  primary: {
    flex: 1,
    backgroundColor: GREEN,
    borderRadius: 12,
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryText: { color: CREAM, fontWeight: "700" },
  secondary: {
    flex: 1,
    borderRadius: 12,
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: GREEN,
  },
  secondaryText: { color: GREEN, fontWeight: "700" },
  settingsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#fff",
    borderRadius: 14,
    paddingHorizontal: 14,
    minHeight: 52,
    borderWidth: 1,
    borderColor: BORDER,
  },
  settingsLabel: { flex: 1, color: "#1B1B1B", fontWeight: "700", fontSize: 16 },
  ratings: { flexDirection: "row", gap: 10 },
  ratingCard: {
    flex: 1,
    gap: 6,
    backgroundColor: "#fff",
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: BORDER,
  },
  ratingLabel: { flexDirection: "row", alignItems: "center", gap: 5 },
  ratingLabelText: { color: GREEN, fontWeight: "700", fontSize: 13 },
  ratingValue: { flexDirection: "row", alignItems: "center", gap: 6 },
  ratingNumber: { fontSize: 18, fontWeight: "800", color: "#1B1B1B" },
  reviewLink: { color: GREEN, fontWeight: "600", fontSize: 13, textDecorationLine: "underline" },
  noRating: { color: MUTED, fontSize: 13 },
  error: { color: "#A33B2B", textAlign: "center" },
});
