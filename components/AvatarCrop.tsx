import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Image, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Defs, Mask, Rect } from "react-native-svg";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { useTranslation } from "react-i18next";

const CREAM = "#F4EFE6";
const GREEN = "#0F3D2E";
const CIRCLE = 280;
const MIN_ZOOM = 1;
const MAX_ZOOM = 5;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function AvatarCrop({
  uri,
  onCancel,
  onConfirm,
}: {
  uri: string | null;
  onCancel: () => void;
  onConfirm: (uri: string) => void;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [stage, setStage] = useState({ width: 0, height: 0 });
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const values = useRef({ scale: 1, x: 0, y: 0 });
  const start = useRef({ scale: 1, x: 0, y: 0 });

  useEffect(() => {
    values.current = { scale: 1, x: 0, y: 0 };
    setTick(0);
    if (!uri) {
      setSize(null);
      return;
    }
    Image.getSize(
      uri,
      (width, height) => setSize({ width, height }),
      () => onCancel()
    );
  }, [uri]);

  const cover = size ? Math.max(CIRCLE / size.width, CIRCLE / size.height) : 1;

  function limits(zoom: number) {
    const dw = (size?.width ?? CIRCLE) * cover * zoom;
    const dh = (size?.height ?? CIRCLE) * cover * zoom;
    return {
      maxX: Math.max(0, (dw - CIRCLE) / 2),
      maxY: Math.max(0, (dh - CIRCLE) / 2),
    };
  }

  function commit(scale: number, x: number, y: number) {
    const zoom = clamp(scale, MIN_ZOOM, MAX_ZOOM);
    const { maxX, maxY } = limits(zoom);
    values.current = { scale: zoom, x: clamp(x, -maxX, maxX), y: clamp(y, -maxY, maxY) };
    setTick((n) => n + 1);
  }

  const gestures = useMemo(
    () =>
      Gesture.Simultaneous(
        Gesture.Pinch()
          .onBegin(() => {
            start.current = { ...values.current };
          })
          .onUpdate((event) => {
            const next = clamp(start.current.scale * event.scale, MIN_ZOOM, MAX_ZOOM);
            const ratio = next / start.current.scale;
            const cx = stage.width / 2;
            const cy = stage.height / 2;
            const fx = event.focalX - cx;
            const fy = event.focalY - cy;
            commit(next, fx - (fx - start.current.x) * ratio, fy - (fy - start.current.y) * ratio);
          }),
        Gesture.Pan()
          .minPointers(1)
          .maxPointers(1)
          .onBegin(() => {
            start.current = { ...values.current };
          })
          .onUpdate((event) => {
            commit(start.current.scale, start.current.x + event.translationX, start.current.y + event.translationY);
          })
      ),
    [cover, size, stage.height, stage.width]
  );

  if (!uri) return null;

  const { scale, x: tx, y: ty } = values.current;
  const displayW = (size?.width ?? CIRCLE) * cover * scale;
  const displayH = (size?.height ?? CIRCLE) * cover * scale;
  const imageLeft = stage.width / 2 - displayW / 2 + tx;
  const imageTop = stage.height / 2 - displayH / 2 + ty;
  const circleX = stage.width / 2;
  const circleY = stage.height / 2;

  async function confirm() {
    if (!size || !uri) return;
    try {
      setBusy(true);
      const factor = cover * scale;
      const originX = clamp(Math.round((circleX - CIRCLE / 2 - imageLeft) / factor), 0, size.width - 1);
      const originY = clamp(Math.round((circleY - CIRCLE / 2 - imageTop) / factor), 0, size.height - 1);
      const crop = clamp(Math.round(CIRCLE / factor), 1, Math.min(size.width - originX, size.height - originY));
      const result = await manipulateAsync(
        uri,
        [
          { crop: { originX, originY, width: crop, height: crop } },
          { resize: { width: 1080, height: 1080 } },
        ],
        { compress: 0.85, format: SaveFormat.JPEG }
      );
      onConfirm(result.uri);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible animationType="fade" onRequestClose={onCancel}>
      <GestureHandlerRootView style={styles.flex}>
        <View style={[styles.screen, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
          <Text style={styles.hint}>{t("profile.cropHint")}</Text>
          <GestureDetector gesture={gestures}>
            <View style={styles.stage} onLayout={(event) => setStage(event.nativeEvent.layout)}>
              {size && stage.width > 0 ? (
                // tick forces the image to follow pinch / pan.
                <>
                  <Image
                    source={{ uri }}
                    style={{
                      position: "absolute",
                      width: displayW,
                      height: displayH,
                      left: imageLeft,
                      top: imageTop,
                    }}
                  />
                  <Svg pointerEvents="none" width={stage.width} height={stage.height} style={StyleSheet.absoluteFill}>
                    <Defs>
                      <Mask id="hole">
                        <Rect width={stage.width} height={stage.height} fill="white" />
                        <Circle cx={circleX} cy={circleY} r={CIRCLE / 2} fill="black" />
                      </Mask>
                    </Defs>
                    <Rect
                      width={stage.width}
                      height={stage.height}
                      fill="rgba(0,0,0,0.55)"
                      mask="url(#hole)"
                    />
                    <Circle
                      cx={circleX}
                      cy={circleY}
                      r={CIRCLE / 2}
                      fill="none"
                      stroke={CREAM}
                      strokeWidth={2}
                    />
                  </Svg>
                </>
              ) : (
                <ActivityIndicator color={CREAM} />
              )}
            </View>
          </GestureDetector>
          <View style={styles.actions}>
            <Pressable style={styles.secondary} onPress={onCancel} disabled={busy}>
              <Text style={styles.secondaryText}>{t("dates.cancel")}</Text>
            </Pressable>
            <Pressable style={styles.primary} onPress={confirm} disabled={busy || !size}>
              {busy ? <ActivityIndicator color={CREAM} /> : <Text style={styles.primaryText}>{t("dates.done")}</Text>}
            </Pressable>
          </View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: "#111", justifyContent: "space-between" },
  hint: { color: CREAM, fontWeight: "700", textAlign: "center", fontSize: 16, paddingHorizontal: 20 },
  stage: { flex: 1 },
  actions: { flexDirection: "row", gap: 12, paddingHorizontal: 20 },
  primary: {
    flex: 1,
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: GREEN,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryText: { color: CREAM, fontWeight: "700" },
  secondary: {
    flex: 1,
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: CREAM,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: { color: CREAM, fontWeight: "700" },
});
