import { useEffect, useRef, useState } from "react";
import {
  Dimensions,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const CREAM = "#F4EFE6";

export function PhotoLightbox({
  uris,
  index,
  headers,
  onClose,
}: {
  uris: string[];
  index: number | null;
  headers?: Record<string, string>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const width = Dimensions.get("window").width;
  const open = index !== null && uris.length > 0;
  const [page, setPage] = useState(index ?? 0);

  useEffect(() => {
    if (index === null) return;
    setPage(index);
    const frame = requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ x: index * width, animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [index, width, open]);

  return (
    <Modal visible={open} animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.screen}>
        <Pressable
          style={[styles.close, { top: insets.top + 8 }]}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t("map.close")}
          hitSlop={10}
        >
          <Ionicons name="close" size={28} color={CREAM} />
        </Pressable>
        {uris.length > 1 ? (
          <Text style={[styles.count, { top: insets.top + 16 }]}>
            {page + 1}/{uris.length}
          </Text>
        ) : null}
        <ScrollView
          ref={scrollRef}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(event) => {
            setPage(Math.round(event.nativeEvent.contentOffset.x / width));
          }}
        >
          {uris.map((uri, i) => (
            <View key={`${uri}-${i}`} style={{ width, height: "100%", justifyContent: "center" }}>
              <Image source={{ uri, headers }} style={styles.image} resizeMode="contain" />
            </View>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#000" },
  close: {
    position: "absolute",
    right: 16,
    zIndex: 2,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#0008",
    alignItems: "center",
    justifyContent: "center",
  },
  count: {
    position: "absolute",
    alignSelf: "center",
    zIndex: 2,
    color: CREAM,
    fontWeight: "700",
  },
  image: { width: "100%", height: "80%" },
});
