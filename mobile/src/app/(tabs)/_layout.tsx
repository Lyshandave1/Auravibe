import React, { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Keyboard, Platform, StyleSheet, View } from "react-native";
import { Tabs, usePathname, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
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

const NAV_ROW_HEIGHT = 48;

function AppleFloatingTabBar({ state, navigation }: any) {
  const { colors, mode } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();
  // Keep nav icons cleanly balanced just above the gesture bar and anchored past the bottom edge (-2px)
  const bottomPad = Math.max(insets.bottom - 6, 9) + 2;
  const dockBg = colors.navBg;
  const dockBorder = colors.border;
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
    <Animated.View
      style={[
        styles.dockOuter,
        {
          opacity: dockOpacity,
          backgroundColor: dockBg,
          borderColor: dockBorder,
          paddingBottom: bottomPad,
          elevation: mode === "dark" ? 10 : 6,
        },
      ]}
    >
      {/* Seamless Mini Player (renders only when a song is active; progress bar divides it from Bottom Nav) */}
      <MiniPlayer inline />

      {/* Always-Visible Flush Bottom Nav Bar */}
      <View style={styles.navBar}>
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
    </Animated.View>
  );
}

export default function TabsLayout() {
  const { colors } = useAppTheme();
  const renderTabBar = useCallback((props: any) => <AppleFloatingTabBar {...props} />, []);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: colors.bg },
        }}
        tabBar={renderTabBar}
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
    left: -1,
    right: -1,
    bottom: -2,
    borderTopLeftRadius: 10,
    borderTopRightRadius: 10,
    borderWidth: 1,
    borderBottomWidth: 0,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.14,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: -3 },
  },
  navBar: {
    flexDirection: "row",
    alignItems: "center",
    height: NAV_ROW_HEIGHT,
    paddingHorizontal: 10,
  },
  tabItem: {
    flex: 1,
    height: NAV_ROW_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
  },
});
