import React, { useEffect, useRef, useState } from "react";
import { Animated, Keyboard, Platform, StyleSheet, View } from "react-native";
import { Tabs, usePathname, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppTheme } from "@/context/theme-context";
import { MiniPlayer } from "@/components/mini-player";
import { Tap } from "@/components/tap";

const TAB_ITEMS: {
  name: string;
  href: "/" | "/search" | "/library" | "/profile";
  label: string;
  activeIcon: keyof typeof Ionicons.glyphMap;
  inactiveIcon: keyof typeof Ionicons.glyphMap;
}[] = [
  { name: "index", href: "/", label: "Home", activeIcon: "home", inactiveIcon: "home-outline" },
  { name: "search", href: "/search", label: "Search", activeIcon: "search", inactiveIcon: "search-outline" },
  { name: "library", href: "/library", label: "Library", activeIcon: "library", inactiveIcon: "library-outline" },
  { name: "profile", href: "/profile", label: "Profile", activeIcon: "person", inactiveIcon: "person-outline" },
];

function AppleFloatingTabBar({ state, navigation }: any) {
  const { colors, mode } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();
  const bottomPad = Math.max(12, insets.bottom + 6);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const dockOpacity = useRef(new Animated.Value(1)).current;
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const showEvt = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvt = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const s1 = Keyboard.addListener(showEvt, () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      dockOpacity.setValue(0);
      setKeyboardOpen(true);
    });
    const s2 = Keyboard.addListener(hideEvt, () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      // Wait for Android window height to finish expanding so dock never drops from mid-screen
      hideTimerRef.current = setTimeout(() => {
        setKeyboardOpen(false);
        Animated.timing(dockOpacity, {
          toValue: 1,
          duration: 140,
          useNativeDriver: true,
        }).start();
      }, Platform.OS === "android" ? 180 : 0);
    });
    return () => {
      s1.remove();
      s2.remove();
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, [dockOpacity]);

  if (keyboardOpen) return null;

  const activeRouteName =
    state?.routes?.[state?.index]?.name ||
    (pathname === "/search"
      ? "search"
      : pathname === "/library"
        ? "library"
        : pathname === "/profile"
          ? "profile"
          : "index");

  return (
    <Animated.View pointerEvents="box-none" style={[styles.dockOuter, { opacity: dockOpacity }]}>
      {/* Soft Apple-style bottom fade scrim so scrolling content never clashes behind pills */}
      <LinearGradient
        pointerEvents="none"
        colors={
          mode === "dark"
            ? ["rgba(11,12,16,0)", "rgba(11,12,16,0.82)", "rgba(11,12,16,0.98)"]
            : ["rgba(231,234,239,0)", "rgba(231,234,239,0.84)", "rgba(231,234,239,0.98)"]
        }
        style={[styles.scrim, { height: 150 + insets.bottom }]}
      />

      <View
        pointerEvents="box-none"
        style={[styles.dockStack, { paddingBottom: bottomPad }]}
      >
        {/* Aligned Floating Mini Player */}
        <MiniPlayer inline />

        {/* Maya-style Icon-Only Floating Pill Nav (matched surface colors) */}
        <View
          style={[
            styles.pillBar,
            {
              backgroundColor:
                mode === "dark" ? "rgba(22, 24, 32, 0.96)" : "rgba(246, 247, 250, 0.97)",
              borderColor:
                mode === "dark" ? "rgba(255, 255, 255, 0.14)" : "rgba(15, 23, 42, 0.12)",
            },
          ]}
        >
          {TAB_ITEMS.map((cfg) => {
            const focused = activeRouteName === cfg.name;

            const onPress = () => {
              if (focused) return;
              if (typeof navigation?.navigate === "function") {
                navigation.navigate(cfg.name);
              } else {
                router.replace(cfg.href);
              }
            };

            return (
              <Tap
                key={cfg.name}
                onPress={onPress}
                activeOpacity={0.6}
                hitSlop={10}
                accessibilityRole="tab"
                accessibilityLabel={cfg.label}
                style={styles.tabItem}
              >
                <Ionicons
                  name={focused ? cfg.activeIcon : cfg.inactiveIcon}
                  size={23}
                  color={focused ? colors.accent : colors.muted}
                />
              </Tap>
            );
          })}
        </View>
      </View>
    </Animated.View>
  );
}

export default function TabsLayout() {
  const { colors } = useAppTheme();

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: colors.bg },
        }}
        tabBar={(props) => <AppleFloatingTabBar {...props} />}
      >
        <Tabs.Screen name="index" options={{ title: "Home" }} />
        <Tabs.Screen name="search" options={{ title: "Search" }} />
        <Tabs.Screen name="library" options={{ title: "Library" }} />
        <Tabs.Screen name="profile" options={{ title: "Profile" }} />
      </Tabs>
    </View>
  );
}

const styles = StyleSheet.create({
  dockOuter: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
  },
  scrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
  },
  dockStack: {
    paddingHorizontal: 14,
    gap: 8,
  },
  pillBar: {
    flexDirection: "row",
    alignItems: "center",
    height: 54,
    marginHorizontal: 12,
    paddingHorizontal: 10,
    borderRadius: 24,
    borderWidth: 1,
    elevation: 16,
    shadowColor: "#000",
    shadowOpacity: 0.4,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
  },
  tabItem: {
    flex: 1,
    height: 46,
    alignItems: "center",
    justifyContent: "center",
  },
});
