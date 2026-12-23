import { useEffect, useState, type ReactNode } from "react";
import { Image, StyleSheet, View } from "react-native";
import * as SplashScreen from "expo-splash-screen";

SplashScreen.preventAutoHideAsync().catch(() => {});

const GREEN = "#0F3D2E";

export function AppSplash({ children, ready }: { children: ReactNode; ready: boolean }) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    (async () => {
      await SplashScreen.hideAsync().catch(() => {});
      if (!cancelled) setVisible(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [ready]);

  return (
    <View style={styles.root}>
      {children}
      {visible ? (
        <View style={styles.overlay} pointerEvents="none">
          <Image
            source={require("../assets/logo-cream.png")}
            style={styles.logo}
            resizeMode="contain"
            accessibilityLabel="Kypsea"
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: GREEN,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 100,
  },
  logo: {
    width: "72%",
    maxWidth: 280,
    height: 72,
  },
});
