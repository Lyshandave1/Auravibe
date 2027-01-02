import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { WebView } from "react-native-webview";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useAppTheme } from "@/context/theme-context";
import { Tap as Pressable } from "@/components/tap";

const KOFI_EMBED_URL =
  "https://ko-fi.com/lyshandave/?hidefeed=true&widget=true&embed=true";

const SUPPORT_HIGHLIGHTS = [
  "Keeps Auravibe 100% free & ad-free for everyone",
  "Covers high-speed 320kbps audio streaming servers",
  "Funds continuous mobile & desktop updates",
  "One-time $1 contribution — no recurring charges",
];

export default function SupportDonationScreen() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [webLoading, setWebLoading] = useState(true);

  const openKofiSheet = useCallback(() => {
    setWebLoading(true);
    setSheetOpen(true);
  }, []);

  const closeKofiSheet = useCallback(() => {
    setSheetOpen(false);
  }, []);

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
        <View style={styles.header}>
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/profile"))}
            style={[styles.backBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <Ionicons name="arrow-back" size={18} color={colors.fg} />
          </Pressable>
          <Text style={[styles.heading, { color: colors.fg }]}>Support Auravibe</Text>
        </View>

        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.accent, borderWidth: 1.5 },
          ]}
        >
          <View style={styles.topRow}>
            <View style={[styles.heartBox, { backgroundColor: colors.accentSoft }]}>
              <Ionicons name="heart" size={24} color={colors.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.planTitle, { color: colors.fg }]}>One-Time Donation</Text>
              <Text style={[styles.planSub, { color: colors.muted }]}>
                No subscription · Never auto-renews
              </Text>
            </View>
          </View>

          <View style={styles.priceRow}>
            <Text style={[styles.price, { color: colors.fg }]}>$1</Text>
            <Text style={{ color: colors.muted, fontSize: 13, fontWeight: "600" }}>
              USD · one-time
            </Text>
          </View>

          <Text style={[styles.desc, { color: colors.muted }]}>
            Auravibe is completely free to use. If you enjoy the app, a $1 contribution goes directly toward server and streaming costs.
          </Text>

          <View style={[styles.benefitsWrap, { borderTopColor: colors.border }]}>
            <Text style={[styles.benefitsLabel, { color: colors.muted }]}>
              WHAT YOUR SUPPORT COVERS
            </Text>
            {SUPPORT_HIGHLIGHTS.map((item) => (
              <View key={item} style={styles.benefitRow}>
                <Ionicons name="checkmark" size={16} color={colors.accent} />
                <Text style={[styles.benefitText, { color: colors.fg }]}>{item}</Text>
              </View>
            ))}
          </View>

          <Pressable
            onPress={openKofiSheet}
            style={[styles.donateBtn, { backgroundColor: colors.accent }]}
          >
            <Ionicons name="heart" size={16} color="#ffffff" />
            <Text style={styles.donateBtnText}>Donate $1</Text>
          </Pressable>

          <Text style={[styles.secureNote, { color: colors.muted }]}>
            Powered by Ko-fi · PayPal, Visa, Mastercard, Maya & GCash Card supported
          </Text>
        </View>
      </ScrollView>

      {/* Rounded slide-up in-app Ko-fi donation bottom sheet */}
      <Modal
        visible={sheetOpen}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={closeKofiSheet}
      >
        <View style={styles.sheetBackdrop}>
          <Pressable style={styles.backdropDismiss} onPress={closeKofiSheet} />
          <View
            style={[
              styles.sheetContainer,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom, 8),
              },
            ]}
          >
            <View style={styles.sheetHandleWrap}>
              <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
            </View>
            <View style={[styles.sheetHeader, { borderBottomColor: colors.border }]}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Ionicons name="heart" size={16} color={colors.accent} />
                <Text style={[styles.sheetTitle, { color: colors.fg }]}>Support Auravibe · $1</Text>
              </View>
              <Pressable onPress={closeKofiSheet} hitSlop={12} style={styles.closeBtn}>
                <Ionicons name="close" size={20} color={colors.fg} />
              </Pressable>
            </View>
            <View style={styles.webWrap}>
              <WebView
                source={{ uri: KOFI_EMBED_URL }}
                style={{ flex: 1, backgroundColor: "#ffffff" }}
                javaScriptEnabled
                domStorageEnabled
                thirdPartyCookiesEnabled
                sharedCookiesEnabled
                setSupportMultipleWindows={false}
                onLoadStart={() => setWebLoading(true)}
                onLoadEnd={() => setWebLoading(false)}
              />
              {webLoading && (
                <View style={[styles.webLoader, { backgroundColor: colors.surface }]}>
                  <ActivityIndicator size="small" color={colors.accent} />
                </View>
              )}
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 16 },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  heading: { fontSize: 22, fontWeight: "800" },
  card: { borderRadius: 20, borderWidth: 1, padding: 18 },
  topRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  heartBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  planTitle: { fontSize: 18, fontWeight: "800" },
  planSub: { fontSize: 12, marginTop: 2 },
  priceRow: { flexDirection: "row", alignItems: "baseline", gap: 6, marginTop: 14 },
  price: { fontSize: 34, fontWeight: "900", fontVariant: ["tabular-nums"] },
  desc: { fontSize: 13, lineHeight: 19, marginTop: 8 },
  benefitsWrap: { marginTop: 16, paddingTop: 14, borderTopWidth: 1, gap: 9 },
  benefitsLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 0.8, marginBottom: 2 },
  benefitRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  benefitText: { fontSize: 13, flex: 1 },
  donateBtn: {
    marginTop: 18,
    height: 48,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  donateBtnText: { color: "#ffffff", fontSize: 15, fontWeight: "800" },
  secureNote: { fontSize: 11, textAlign: "center", marginTop: 10 },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.58)",
    justifyContent: "flex-end",
  },
  backdropDismiss: { flex: 1 },
  sheetContainer: {
    height: "80%",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    overflow: "hidden",
  },
  sheetHandleWrap: { alignItems: "center", paddingTop: 10, paddingBottom: 4 },
  sheetHandle: { width: 40, height: 4, borderRadius: 2 },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  sheetTitle: { fontSize: 15, fontWeight: "800" },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  webWrap: { flex: 1, position: "relative" },
  webLoader: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
});
