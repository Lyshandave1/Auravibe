import React, { useState } from "react";
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { requestNotificationPermissionsAsync } from "expo-audio";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useAppTheme } from "@/context/theme-context";
import { useAppSheet } from "@/context/sheet-context";
import { useData } from "@/context/data-context";
import { useAuth } from "@/context/auth-context";
import { InAppBrowserModal } from "@/components/in-app-browser-modal";
import { Tap as Pressable } from "@/components/tap";
import { ToggleSwitch } from "@/components/toggle-switch";

const TABS = ["Playback", "Account", "Privacy", "Application"] as const;
type SettingsTab = (typeof TABS)[number];

const QUALITIES = [
  { id: "low", label: "Low (128 kbps)" },
  { id: "normal", label: "Normal (256 kbps)" },
  { id: "high", label: "High (Lossless 320 kbps)" },
];

const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "fil", label: "Filipino" },
  { code: "es", label: "Español" },
  { code: "fr", label: "Français" },
];

export default function SettingsScreen() {
  const { colors } = useAppTheme();
  const { showSheet } = useAppSheet();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { settings, updateSettings } = useData();
  const { user, logout } = useAuth();

  const [tab, setTab] = useState<SettingsTab>("Playback");
  const [webModal, setWebModal] = useState<{ url: string; title: string } | null>(null);

  const openQualityPicker = () => {
    const current = settings.audioQuality || "high";
    showSheet({
      title: "Audio Quality",
      subtitle: "Choose streaming audio bitrate",
      actions: QUALITIES.map((q) => ({
        label: q.label,
        icon: current === q.id ? "checkmark-circle" : "ellipse-outline",
        tone: current === q.id ? "accent" : "default",
        onPress: () => updateSettings({ audioQuality: q.id }),
      })),
    });
  };

  const openLanguagePicker = () => {
    const current = settings.language || "en";
    showSheet({
      title: "Language",
      subtitle: "Choose your preferred display language",
      actions: LANGUAGES.map((l) => ({
        label: l.label,
        icon: current === l.code ? "checkmark-circle" : "ellipse-outline",
        tone: current === l.code ? "accent" : "default",
        onPress: () => updateSettings({ language: l.code }),
      })),
    });
  };

  const qualityLabel =
    QUALITIES.find((q) => q.id === (settings.audioQuality || "high"))?.label ||
    "High (Lossless 320 kbps)";
  const langLabel =
    LANGUAGES.find((l) => l.code === (settings.language || "en"))?.label || "English";

  const Row = ({
    title,
    desc,
    right,
    onPress,
  }: {
    title: string;
    desc?: string;
    right: React.ReactNode;
    onPress?: () => void;
  }) =>
    onPress ? (
      <Pressable
        activeOpacity={0.92}
        onPress={onPress}
        style={[styles.row, { borderBottomColor: colors.border }]}
      >
        <View style={{ flex: 1, minWidth: 0, paddingRight: 12 }}>
          <Text style={[styles.rowTitle, { color: colors.fg }]}>{title}</Text>
          {desc ? <Text style={[styles.rowDesc, { color: colors.muted }]}>{desc}</Text> : null}
        </View>
        {right}
      </Pressable>
    ) : (
      <View style={[styles.row, { borderBottomColor: colors.border }]}>
        <View style={{ flex: 1, minWidth: 0, paddingRight: 12 }}>
          <Text style={[styles.rowTitle, { color: colors.fg }]}>{title}</Text>
          {desc ? <Text style={[styles.rowDesc, { color: colors.muted }]}>{desc}</Text> : null}
        </View>
        {right}
      </View>
    );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingTop: 10,
          paddingHorizontal: 16,
          paddingBottom: 120,
        }}
        showsVerticalScrollIndicator={false}
        overScrollMode="never"
        keyboardShouldPersistTaps="handled"
      >
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/profile"))}
          style={[styles.backBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <Ionicons name="arrow-back" size={18} color={colors.fg} />
        </Pressable>
        <Text style={[styles.heading, { color: colors.fg }]}>Settings</Text>
      </View>

      {/* Underline Tabs (Matches Desktop Settings.tsx) */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ borderBottomWidth: 1, borderBottomColor: colors.border, marginBottom: 8 }}
        contentContainerStyle={{ gap: 22 }}
      >
        {TABS.map((t) => {
          const active = tab === t;
          return (
            <Pressable
              key={t}
              onPress={() => setTab(t)}
              style={[
                styles.tabBtn,
                { borderBottomColor: active ? colors.accent : "transparent" },
              ]}
            >
              <Text style={[styles.tabText, { color: active ? colors.fg : colors.muted }]}>
                {t}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {tab === "Playback" && (
        <View>
          <Row
            title="Autoplay"
            desc="Automatically play the next song when the current one ends"
            onPress={() => updateSettings({ autoplay: !(settings.autoplay ?? true) })}
            right={
              <ToggleSwitch
                value={settings.autoplay ?? true}
                interactive={false}
                activeColor={colors.accent}
              />
            }
          />
          <Row
            title="Crossfade"
            desc="Smoothly blend between songs"
            onPress={() => updateSettings({ crossfade: !(settings.crossfade ?? false) })}
            right={
              <ToggleSwitch
                value={settings.crossfade ?? false}
                interactive={false}
                activeColor={colors.accent}
              />
            }
          />
          <Row
            title="Audio Quality"
            desc="Higher quality uses more data"
            onPress={openQualityPicker}
            right={
              <View
                style={[styles.pillBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <Text style={{ color: colors.fg, fontSize: 12, fontWeight: "600" }}>
                  {qualityLabel}
                </Text>
              </View>
            }
          />
        </View>
      )}

      {tab === "Account" && (
        <View>
          <Row
            title="Profile Settings"
            desc="Edit your name, bio and avatar"
            right={
              <Pressable
                onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/profile"))}
                style={[styles.pillBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <Text style={{ color: colors.fg, fontSize: 12, fontWeight: "600" }}>Open Profile</Text>
              </Pressable>
            }
          />
          <Row
            title={user ? "Sign Out" : "Sign In"}
            desc={user ? "Sign out of your account on this device" : "Sign in to sync your library & preferences"}
            right={
              <Pressable
                onPress={() => {
                  if (!user) {
                    if (router.canGoBack()) router.back();
                    else router.replace("/(tabs)/profile");
                    return;
                  }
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
                }}
                style={[styles.pillBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <Text style={{ color: user ? colors.danger : colors.accent, fontSize: 12, fontWeight: "700" }}>
                  {user ? "Sign Out" : "Sign In"}
                </Text>
              </Pressable>
            }
          />
        </View>
      )}

      {tab === "Privacy" && (
        <View>
          <Row
            title="Save Listening History"
            desc="Keep a record of songs you play"
            onPress={() => updateSettings({ saveHistory: !(settings.saveHistory ?? true) })}
            right={
              <ToggleSwitch
                value={settings.saveHistory ?? true}
                interactive={false}
                activeColor={colors.accent}
              />
            }
          />
          <Row
            title="Personalized Recommendations"
            desc="Use your activity to tailor suggestions"
            onPress={() => updateSettings({ personalized: !(settings.personalized ?? true) })}
            right={
              <ToggleSwitch
                value={settings.personalized ?? true}
                interactive={false}
                activeColor={colors.accent}
              />
            }
          />
          <Row
            title="Privacy Policy"
            desc="Read how Auravibe protects your account data, identity, and personal uploads"
            onPress={() =>
              setWebModal({
                url: "https://auravibe-app.vercel.app/privacy",
                title: "Privacy Policy",
              })
            }
            right={
              <View
                style={[styles.pillBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <Text style={{ color: colors.fg, fontSize: 12, fontWeight: "600" }}>View Policy</Text>
              </View>
            }
          />
        </View>
      )}

      {tab === "Application" && (
        <View>
          <Row
            title="Notifications"
            desc="New releases and recommendations"
            onPress={() => {
              const nextVal = !(settings.notifications ?? true);
              updateSettings({ notifications: nextVal });
              if (nextVal && Platform.OS === "android") {
                requestNotificationPermissionsAsync().catch(() => {});
              }
            }}
            right={
              <ToggleSwitch
                value={settings.notifications ?? true}
                interactive={false}
                activeColor={colors.accent}
              />
            }
          />
          <Row
            title="Language"
            desc="Choose your preferred display language"
            onPress={openLanguagePicker}
            right={
              <View
                style={[styles.pillBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <Text style={{ color: colors.fg, fontSize: 12, fontWeight: "600" }}>{langLabel}</Text>
              </View>
            }
          />
          <Row
            title="Help"
            desc="Get answers to common questions"
            right={
              <Pressable
                onPress={() =>
                  showSheet({
                    title: "Auravibe Help",
                    subtitle:
                      "Stream music, sync lyrics, and manage playlists seamlessly across web and mobile.",
                  })
                }
                style={[styles.pillBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <Text style={{ color: colors.fg, fontSize: 12, fontWeight: "600" }}>Open Guide</Text>
              </Pressable>
            }
          />
          <Row
            title="About"
            desc="Auravibe — Stream, discover and feel the rhythm"
            right={
              <Pressable
                onPress={() =>
                  showSheet({
                    title: "Auravibe Mobile",
                    subtitle: "Version 1.0.0 · Connected to Auravibe Cloud API.",
                  })
                }
                style={[styles.pillBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <Text style={{ color: colors.fg, fontSize: 12, fontWeight: "600" }}>View Details</Text>
              </Pressable>
            }
          />
          <Row
            title="Terms of Service"
            desc="Service terms, YouTube API compliance & DMCA safe harbor guidelines"
            onPress={() =>
              setWebModal({
                url: "https://auravibe-app.vercel.app/terms",
                title: "Terms of Service",
              })
            }
            right={
              <View
                style={[styles.pillBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <Text style={{ color: colors.fg, fontSize: 12, fontWeight: "600" }}>View Terms</Text>
              </View>
            }
          />
        </View>
      )}
      </ScrollView>

      <InAppBrowserModal
        visible={Boolean(webModal)}
        url={webModal?.url || ""}
        title={webModal?.title || "Auravibe"}
        onClose={() => setWebModal(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 14 },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  heading: { fontSize: 24, fontWeight: "800" },
  tabBtn: { paddingVertical: 10, borderBottomWidth: 2 },
  tabText: { fontSize: 14, fontWeight: "700" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 16,
    borderBottomWidth: 1,
  },
  rowTitle: { fontSize: 14, fontWeight: "700" },
  rowDesc: { fontSize: 12, marginTop: 3, lineHeight: 17 },
  pillBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
});
