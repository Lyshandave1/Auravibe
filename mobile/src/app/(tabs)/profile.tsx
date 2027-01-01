import React, { useCallback } from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useAppTheme } from "@/context/theme-context";
import { useAppSheet } from "@/context/sheet-context";
import { useAuth } from "@/context/auth-context";
import { useData } from "@/context/data-context";
import { Tap as Pressable } from "@/components/tap";
import { ToggleSwitch } from "@/components/toggle-switch";
import { resolveUrl } from "@/lib/api";

export default function ProfileScreen() {
  const { colors, mode, toggleTheme } = useAppTheme();
  const { showSheet } = useAppSheet();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, signingIn, signInWithGoogle, logout } = useAuth();
  const { favorites, playlists, history, followedArtists, stats, updateSettings } = useData();

  const songsPlayed = Math.max(stats?.totalPlays ?? stats?.songsPlayed ?? 0, history.length);
  const favCount = favorites.length;
  const plCount = playlists.length;
  const followedCount = followedArtists.length;

  const handleToggleTheme = useCallback(() => {
    const next = mode === "dark" ? "light" : "dark";
    toggleTheme();
    updateSettings({ theme: next });
  }, [mode, toggleTheme, updateSettings]);

  const handleGoogleSignIn = useCallback(async () => {
    if (signingIn) return;
    const res = await signInWithGoogle();
    if (!res.ok && !res.cancelled && res.error) {
      showSheet({
        title: "Sign In Failed",
        subtitle: res.error,
        actions: [],
      });
    }
  }, [signingIn, signInWithGoogle, showSheet]);

  const handleSignOut = useCallback(() => {
    showSheet({
      title: "Sign Out",
      subtitle: "Sign out of your Auravibe account on this device?",
      actions: [
        {
          label: "Sign Out",
          icon: "log-out-outline",
          tone: "destructive",
          onPress: () => logout(),
        },
      ],
    });
  }, [showSheet, logout]);

  const avatar = resolveUrl(user?.picture);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
      <ScrollView
        contentContainerStyle={{
          paddingTop: 10,
          paddingHorizontal: 16,
          paddingBottom: 150,
        }}
        showsVerticalScrollIndicator={false}
        overScrollMode="never"
        keyboardShouldPersistTaps="handled"
      >
        {/* Clean Profile Header */}
        <Text style={[styles.heading, { color: colors.fg }]}>Profile</Text>

        {/* Identity Card */}
        <View
          style={[
            styles.identityCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          {avatar ? (
            <Image source={{ uri: avatar }} style={styles.avatar} contentFit="cover" />
          ) : (
            <View style={[styles.avatar, { backgroundColor: "#f97316", alignItems: "center", justifyContent: "center" }]}>
              <Text style={styles.avatarInitial}>
                {(user?.name || user?.email || "A").slice(0, 1).toUpperCase()}
              </Text>
            </View>
          )}

          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text numberOfLines={1} style={[styles.name, { color: colors.fg }]}>
                {user?.name || "Guest Listener"}
              </Text>
              {(user?.isPro || user?.plan === "premium") && (
                <View style={[styles.proBadge, { backgroundColor: colors.accent }]}>
                  <Text style={styles.proBadgeText}>PRO</Text>
                </View>
              )}
            </View>
            <Text numberOfLines={1} style={[styles.email, { color: colors.muted }]}>
              {user ? user.email : "Sign in to sync your playlists & favorites"}
            </Text>
          </View>
        </View>

        {/* 2x2 Real Stats Grid (Tappable shortcuts) */}
        <View style={styles.statsGrid}>
          {[
            {
              val: String(songsPlayed),
              label: "Songs played",
              onPress: () => router.push({ pathname: "/(tabs)/library", params: { tab: "Recently Played" } }),
            },
            {
              val: String(favCount),
              label: "Favorites",
              onPress: () => router.push({ pathname: "/(tabs)/library", params: { tab: "Favorites" } }),
            },
            {
              val: String(plCount),
              label: "Playlists",
              onPress: () => router.push({ pathname: "/(tabs)/library", params: { tab: "Playlists" } }),
            },
            {
              val: String(followedCount),
              label: "Following",
              onPress: () => router.push({ pathname: "/(tabs)/library", params: { tab: "Artists" } }),
            },
          ].map((item) => (
            <Pressable
              key={item.label}
              onPress={item.onPress}
              style={[styles.statCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              <Text style={[styles.statVal, { color: colors.fg }]}>{item.val}</Text>
              <Text style={[styles.statLabel, { color: colors.muted }]}>{item.label}</Text>
            </Pressable>
          ))}
        </View>

        {/* Account & Settings (Exact 5 items requested) */}
        <Text style={[styles.sectionLabel, { color: colors.muted }]}>ACCOUNT & SETTINGS</Text>
        <View
          style={[
            styles.menuCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          {/* 1. Appearance (Tap anywhere on the row — crisp 100% opacity, no blur) */}
          <Pressable
            activeOpacity={0.92}
            onPress={handleToggleTheme}
            style={[styles.menuRow, { borderBottomColor: colors.border }]}
          >
            <View style={styles.iconPlain}>
              <Ionicons name={mode === "dark" ? "moon-outline" : "sunny-outline"} size={20} color={colors.fg} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.menuTitle, { color: colors.fg }]}>Appearance</Text>
              <Text style={[styles.menuSub, { color: colors.muted }]}>
                {mode === "dark" ? "Dark Mode" : "Light Mode"}
              </Text>
            </View>
            <ToggleSwitch
              value={mode === "dark"}
              interactive={false}
              activeColor={colors.accent}
            />
          </Pressable>

          {/* 2. Subscription */}
          <Pressable
            onPress={() => router.push("/subscription")}
            style={[styles.menuRow, { borderBottomColor: colors.border }]}
          >
            <View style={styles.iconPlain}>
              <Ionicons name="ribbon-outline" size={20} color={colors.fg} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.menuTitle, { color: colors.fg }]}>Subscription</Text>
              <Text style={[styles.menuSub, { color: colors.muted }]}>
                {user?.isPro || user?.plan === "premium" ? "Auravibe PRO · Active" : "Free Plan · Upgrade to PRO"}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.muted} />
          </Pressable>

          {/* 3. Settings (Playback, Account, Privacy, Application) */}
          <Pressable
            onPress={() => router.push("/settings")}
            style={[styles.menuRow, { borderBottomColor: colors.border }]}
          >
            <View style={styles.iconPlain}>
              <Ionicons name="settings-outline" size={20} color={colors.fg} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.menuTitle, { color: colors.fg }]}>Settings</Text>
              <Text style={[styles.menuSub, { color: colors.muted }]}>
                Playback, Account, Privacy, Application
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.muted} />
          </Pressable>

          {/* 4 & 5. Account actions: Signed in → Switch Account + Sign Out | Signed out → Google Sign In */}
          {user ? (
            <>
              <Pressable
                onPress={handleGoogleSignIn}
                style={[styles.menuRow, { borderBottomColor: colors.border }]}
              >
                <View style={styles.iconPlain}>
                  <Ionicons name="swap-horizontal-outline" size={20} color={colors.fg} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.menuTitle, { color: colors.fg }]}>
                    {signingIn ? "Switching Account..." : "Switch Account"}
                  </Text>
                  <Text style={[styles.menuSub, { color: colors.muted }]}>
                    Choose another Google account
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.muted} />
              </Pressable>

              <Pressable
                onPress={handleSignOut}
                style={[styles.menuRow, { borderBottomWidth: 0 }]}
              >
                <View style={styles.iconPlain}>
                  <Ionicons name="log-out-outline" size={20} color={colors.danger} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.menuTitle, { color: colors.danger }]}>Sign Out</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.muted} />
              </Pressable>
            </>
          ) : (
            <Pressable
              onPress={handleGoogleSignIn}
              style={[styles.menuRow, { borderBottomWidth: 0 }]}
            >
              <View style={styles.iconPlain}>
                <Ionicons name="logo-google" size={20} color={colors.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.menuTitle, { color: colors.accent }]}>
                  {signingIn ? "Signing In..." : "Sign In with Google"}
                </Text>
                <Text style={[styles.menuSub, { color: colors.muted }]}>
                  Sync playlists, favorites & history
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.muted} />
            </Pressable>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 26, fontWeight: "800", marginBottom: 14 },
  identityCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    marginBottom: 14,
  },
  avatar: { width: 62, height: 62, borderRadius: 31 },
  avatarInitial: { color: "#ffffff", fontSize: 26, fontWeight: "800" },
  name: { fontSize: 18, fontWeight: "800" },
  email: { fontSize: 12, marginTop: 2 },
  proBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  proBadgeText: { color: "#ffffff", fontSize: 11, fontWeight: "800" },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 20 },
  statCard: { width: "48.4%", padding: 14, borderRadius: 14, borderWidth: 1 },
  statVal: { fontSize: 20, fontWeight: "800", fontVariant: ["tabular-nums"] },
  statLabel: { fontSize: 12, marginTop: 2 },
  sectionLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 1, marginBottom: 8, paddingLeft: 4 },
  menuCard: { borderRadius: 18, borderWidth: 1, overflow: "hidden" },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderBottomWidth: 1,
  },
  iconPlain: { width: 28, alignItems: "center", justifyContent: "center" },
  menuTitle: { fontSize: 14, fontWeight: "700" },
  menuSub: { fontSize: 12, marginTop: 1 },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.58)", justifyContent: "flex-end" },
  modalSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    padding: 20,
    paddingBottom: 32,
    gap: 12,
  },
  modalTitle: { fontSize: 18, fontWeight: "800" },
  modalSub: { fontSize: 12, lineHeight: 18 },
  tokenInput: { height: 44, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, fontSize: 13 },
  primaryBtn: { height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  secondaryBtn: { height: 44, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
});
