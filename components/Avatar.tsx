import { Image, StyleSheet, Text, View } from "react-native";

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function Avatar({ name, uri, size = 72 }: { name: string; uri?: string | null; size?: number }) {
  const shape = { width: size, height: size, borderRadius: size / 2 };
  if (uri) {
    return <Image source={{ uri }} style={shape} />;
  }
  return (
    <View style={[styles.fallback, shape]}>
      <Text style={[styles.text, { fontSize: size * 0.38 }]}>{initials(name)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: { backgroundColor: "#0F3D2E", alignItems: "center", justifyContent: "center" },
  text: { color: "#F4EFE6", fontWeight: "800" },
});
