import { useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { PhotoLightbox } from "./PhotoLightbox";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as ImagePicker from "expo-image-picker";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { useTranslation } from "react-i18next";

export const MAX_SPOT_PHOTOS = 10;
export const MAX_REVIEW_PHOTOS = 3;

const GREEN = "#0F3D2E";
const CREAM = "#F4EFE6";
const MUTED = "#6B6458";
const MAX_EDGE = 1920;

/** iPhone photos are HEIC. The API only stores JPEG, so transcode on the phone, which can read them. */
async function asJpeg(asset: ImagePicker.ImagePickerAsset) {
  const width = asset.width || 0;
  const height = asset.height || 0;
  const tooBig = width > MAX_EDGE || height > MAX_EDGE;
  const actions = tooBig
    ? [{ resize: width >= height ? { width: MAX_EDGE } : { height: MAX_EDGE } }]
    : [];
  const result = await manipulateAsync(asset.uri, actions, { compress: 0.82, format: SaveFormat.JPEG });
  return result.uri;
}

export type DraftPhoto =
  | { key: string; kind: "remote"; id: number; uri: string }
  | { key: string; kind: "local"; uri: string };

export function photosFromSpot(photos: { id: number; url: string }[]): DraftPhoto[] {
  return photos.map((photo) => ({
    key: `remote-${photo.id}`,
    kind: "remote" as const,
    id: photo.id,
    uri: photo.url,
  }));
}

export async function pickPhotos(remaining: number): Promise<string[]> {
  if (remaining <= 0) return [];
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (permission.status !== "granted") return [];
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: true,
    selectionLimit: remaining,
    quality: 0.8,
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  });
  if (result.canceled) return [];
  return Promise.all(result.assets.map(asJpeg));
}

export async function pickAvatar(): Promise<string | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (permission.status !== "granted") return null;
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 0.9,
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  });
  if (result.canceled || !result.assets[0]) return null;
  return asJpeg(result.assets[0]);
}

export function PhotoPicker({
  photos,
  onChange,
  max = MAX_SPOT_PHOTOS,
  showCover = true,
  hintKey = "offer.photosHint",
}: {
  photos: DraftPhoto[];
  onChange: (photos: DraftPhoto[]) => void;
  max?: number;
  showCover?: boolean;
  hintKey?: "offer.photosHint" | "review.photosHint";
}) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState<number | null>(null);

  async function add() {
    const uris = await pickPhotos(max - photos.length);
    onChange([
      ...photos,
      ...uris.map((uri) => ({ key: `local-${uri}-${Date.now()}`, kind: "local" as const, uri })),
    ]);
  }

  function move(index: number, direction: -1 | 1) {
    const next = index + direction;
    if (next < 0 || next >= photos.length) return;
    const copy = [...photos];
    const [item] = copy.splice(index, 1);
    copy.splice(next, 0, item);
    onChange(copy);
  }

  return (
    <View style={styles.wrap}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {photos.map((photo, index) => (
          <View key={photo.key} style={styles.card}>
            <Pressable onPress={() => setPreview(index)} accessibilityRole="button" accessibilityLabel={t("map.openPhoto")}>
              <Image source={{ uri: photo.uri }} style={styles.image} />
            </Pressable>
            {showCover && index === 0 ? (
              <View style={styles.cover}>
                <Text style={styles.coverText}>{t("offer.cover")}</Text>
              </View>
            ) : null}
            <Pressable
              style={styles.remove}
              onPress={() => onChange(photos.filter((item) => item.key !== photo.key))}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t("offer.removePhoto")}
            >
              <Ionicons name="close" size={16} color={CREAM} />
            </Pressable>
            <View style={styles.moves}>
              <Pressable onPress={() => move(index, -1)} disabled={index === 0} hitSlop={6}>
                <Ionicons name="chevron-back" size={18} color={index === 0 ? "#C4BDB0" : GREEN} />
              </Pressable>
              <Pressable onPress={() => move(index, 1)} disabled={index === photos.length - 1} hitSlop={6}>
                <Ionicons name="chevron-forward" size={18} color={index === photos.length - 1 ? "#C4BDB0" : GREEN} />
              </Pressable>
            </View>
          </View>
        ))}
        {photos.length < max ? (
          <Pressable style={styles.add} onPress={add} accessibilityRole="button">
            <Ionicons name="camera-outline" size={28} color={GREEN} />
            <Text style={styles.addText}>{t("offer.addPhotos")}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
      <Text style={styles.hint}>{t(hintKey, { count: max })}</Text>
      <PhotoLightbox uris={photos.map((photo) => photo.uri)} index={preview} onClose={() => setPreview(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  row: { gap: 10, paddingVertical: 2 },
  card: { width: 132, height: 132, borderRadius: 14, overflow: "hidden", backgroundColor: "#E8E2D6" },
  image: { width: "100%", height: "100%" },
  cover: {
    position: "absolute",
    left: 6,
    bottom: 28,
    backgroundColor: GREEN,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  coverText: { color: CREAM, fontWeight: "800", fontSize: 11 },
  remove: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "#0008",
    alignItems: "center",
    justifyContent: "center",
  },
  moves: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 4,
    paddingVertical: 4,
    backgroundColor: "#FFFD",
  },
  add: {
    width: 132,
    height: 132,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: GREEN,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#F8F5EF",
  },
  addText: { color: GREEN, fontWeight: "700", fontSize: 13 },
  hint: { color: MUTED, fontSize: 12 },
});
