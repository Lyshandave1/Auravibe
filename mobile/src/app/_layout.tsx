import React, { useEffect, useMemo } from "react";
import { View } from "react-native";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { SafeAreaProvider } from "react-native-safe-area-context";
import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider as NavThemeProvider,
} from "@react-navigation/native";
import { ThemeProvider, useAppTheme } from "@/context/theme-context";
import { AppSheetHost, AppSheetProvider } from "@/context/sheet-context";
import { AuthProvider } from "@/context/auth-context";
import { DataProvider } from "@/context/data-context";
import { OfflineProvider } from "@/context/offline-context";
import { PlayerProvider } from "@/context/player-context";
import { NowPlayingModal } from "@/components/now-playing-modal";
import { SongActionSheet } from "@/components/song-action-sheet";

function RootNavigator() {
  const { colors, mode } = useAppTheme();

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.bg).catch(() => {});
  }, [colors.bg]);

  const navTheme = useMemo(() => {
    const base = mode === "dark" ? DarkTheme : DefaultTheme;
    return {
      ...base,
      dark: mode === "dark",
      colors: {
        ...base.colors,
        primary: colors.accent,
        background: colors.bg,
        card: colors.surface,
        text: colors.fg,
        border: colors.border,
        notification: colors.accent,
      },
    };
  }, [colors, mode]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style={mode === "dark" ? "light" : "dark"} />
      <NavThemeProvider value={navTheme}>
        <Stack
          screenOptions={{
            headerShown: false,
            animation: "fade",
            animationDuration: 180,
            gestureEnabled: true,
            contentStyle: { backgroundColor: colors.bg },
            navigationBarColor: colors.navBg,
          }}
        >
          <Stack.Screen name="(tabs)" options={{ animation: "none" }} />
          <Stack.Screen name="artist/[name]" />
          <Stack.Screen name="playlist/[id]" />
          <Stack.Screen name="mix/[id]" />
          <Stack.Screen name="section/[id]" />
          <Stack.Screen name="top-artists" />
          <Stack.Screen name="settings" />
          <Stack.Screen name="support" />
        </Stack>
      </NavThemeProvider>
      <NowPlayingModal />
      <SongActionSheet />
      <AppSheetHost />
    </View>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AppSheetProvider>
          <AuthProvider>
            <DataProvider>
              <OfflineProvider>
                <PlayerProvider>
                  <RootNavigator />
                </PlayerProvider>
              </OfflineProvider>
            </DataProvider>
          </AuthProvider>
        </AppSheetProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
