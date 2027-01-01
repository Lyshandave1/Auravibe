import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useAppTheme } from "@/context/theme-context";
import { useAppSheet } from "@/context/sheet-context";
import { useAuth } from "@/context/auth-context";
import { useData } from "@/context/data-context";
import { InAppBrowserModal } from "@/components/in-app-browser-modal";
import { Tap as Pressable } from "@/components/tap";
import { api } from "@/lib/api";

const PRO_BENEFITS = [
  "Ultra HD & Lossless 320kbps Audio",
  "Unlimited Custom Song Uploads",
  "100% Ad-Free uninterrupted playback",
  "Exclusive VIP PRO Badge on profile",
  "Synchronized Karaoke Lyrics",
  "Cross-device instant cloud sync",
];

export default function SubscriptionScreen() {
  const { colors } = useAppTheme();
  const { showSheet } = useAppSheet();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const { subscription, refreshUserData } = useData();
  const [busy, setBusy] = useState(false);
  const [webModal, setWebModal] = useState<{ url: string; title: string } | null>(null);

  const isPro = Boolean(user?.isPro || user?.plan === "premium" || subscription?.isPro);

  const closeWebModal = useCallback(() => {
    setWebModal(null);
    refreshUserData();
  }, [refreshUserData]);

  const handleReturnUrl = useCallback(
    (navUrl: string) => {
      if (
        navUrl.includes("session_id=") ||
        navUrl.includes("/upgrade?success") ||
        navUrl.includes("/upgrade?canceled")
      ) {
        const match = navUrl.match(/[?&]session_id=([^&]+)/);
        if (match?.[1]) {
          api.post("/subscription/sync", { sessionId: decodeURIComponent(match[1]) }).catch(() => {});
        }
        closeWebModal();
      }
    },
    [closeWebModal]
  );

  const handleUpgrade = useCallback(async () => {
    if (busy) return;
    if (!user) {
      showSheet({
        title: "Sign in required",
        subtitle: "Please sign in on your Profile tab before upgrading to Auravibe PRO.",
        actions: [
          {
            label: "Go to Profile",
            icon: "person-outline",
            tone: "accent",
            onPress: () => router.replace("/(tabs)/profile"),
          },
        ],
      });
      return;
    }
    setBusy(true);
    try {
      const res = await api.post<{ url?: string }>("/subscription/checkout", { embedded: false });
      const url = (res.data?.url || "").trim();
      if (/^https:\/\//i.test(url)) {
        setWebModal({ url, title: "Auravibe PRO Checkout" });
        return;
      }
      showSheet({
        title: "Auravibe PRO",
        subtitle: "Checkout is currently unavailable on this server. Please try again shortly.",
      });
    } catch {
      showSheet({
        title: "Auravibe PRO",
        subtitle: "Could not start in-app checkout right now. Please check your connection.",
      });
    } finally {
      setBusy(false);
    }
  }, [busy, user, showSheet, router]);

  const openBillingPortal = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.post<{ url?: string }>("/subscription/portal");
      const url = (res.data?.url || "").trim();
      if (/^https:\/\//i.test(url)) {
        setWebModal({ url, title: "Manage Billing" });
        return;
      }
      showSheet({
        title: "Billing Portal",
        subtitle: "Billing portal is currently unavailable.",
      });
    } catch {
      showSheet({
        title: "Billing Portal",
        subtitle: "Please sign in with an active PRO account to manage billing.",
      });
    } finally {
      setBusy(false);
    }
  }, [busy, showSheet]);

  const handleCancelPro = useCallback(() => {
    showSheet({
      title: "Cancel Auravibe PRO",
      subtitle: "Cancel your PRO subscription immediately?",
      actions: [
        {
          label: "Cancel Subscription",
          icon: "close-circle-outline",
          tone: "destructive",
          onPress: async () => {
            try {
              await api.post("/subscription/cancel-now");
              await refreshUserData();
            } catch {}
          },
        },
      ],
    });
  }, [showSheet, refreshUserData]);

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
        <Text style={[styles.heading, { color: colors.fg }]}>Subscription</Text>
      </View>

      {isPro ? (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View style={[styles.crownBox, { backgroundColor: colors.accentSoft }]}>
              <Ionicons name="ribbon" size={24} color={colors.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text style={[styles.planTitle, { color: colors.fg }]}>Auravibe PRO</Text>
                <View style={styles.activeBadge}>
                  <Text style={styles.activeBadgeText}>Active</Text>
                </View>
              </View>
              <View style={styles.priceRow}>
                <Text style={[styles.price, { color: colors.fg }]}>₱65</Text>
                <Text style={{ color: colors.muted, fontSize: 12 }}>/ month</Text>
              </View>
            </View>
          </View>

          <Text style={[styles.desc, { color: colors.muted }]}>
            Billed monthly via Stripe • Full access to all premium features
          </Text>

          <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
            <Pressable
              onPress={openBillingPortal}
              style={[styles.manageBtn, { flex: 1, marginTop: 0, backgroundColor: colors.bg, borderColor: colors.border }]}
            >
              {busy ? (
                <ActivityIndicator size="small" color={colors.fg} />
              ) : (
                <Text style={{ color: colors.fg, fontSize: 13, fontWeight: "700" }}>
                  Manage Billing
                </Text>
              )}
            </Pressable>
            <Pressable
              onPress={handleCancelPro}
              style={[styles.manageBtn, { paddingHorizontal: 16, marginTop: 0, backgroundColor: colors.bg, borderColor: colors.border }]}
            >
              <Text style={{ color: colors.danger, fontSize: 13, fontWeight: "700" }}>Cancel</Text>
            </Pressable>
          </View>

          <View style={[styles.benefitsWrap, { borderTopColor: colors.border }]}>
            <Text style={[styles.benefitsLabel, { color: colors.muted }]}>YOUR UNLOCKED BENEFITS</Text>
            {PRO_BENEFITS.map((b) => (
              <View key={b} style={styles.benefitRow}>
                <Ionicons name="checkmark" size={16} color={colors.accent} />
                <Text style={[styles.benefitText, { color: colors.fg }]}>{b}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : (
        <View style={{ gap: 14 }}>
          {/* Free Plan */}
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.planTop}>
              <Text style={[styles.planTitle, { color: colors.fg }]}>Free</Text>
              <View style={[styles.tagPill, { backgroundColor: colors.bg }]}>
                <Text style={{ color: colors.muted, fontSize: 11, fontWeight: "700" }}>CURRENT PLAN</Text>
              </View>
            </View>
            <Text style={[styles.planSub, { color: colors.fg }]}>Standard Listening</Text>
            <Text style={[styles.desc, { color: colors.muted }]}>
              Basic audio streaming with cloud upload capacity limits.
            </Text>
            <View style={styles.priceRow}>
              <Text style={[styles.price, { color: colors.fg }]}>₱0</Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>/ month</Text>
            </View>
          </View>

          {/* PRO Plan */}
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.accent, borderWidth: 2 }]}>
            <View style={styles.planTop}>
              <Text style={[styles.planTitle, { color: colors.fg }]}>PRO</Text>
              <View style={[styles.tagPill, { backgroundColor: colors.accentSoft }]}>
                <Text style={{ color: colors.accent, fontSize: 11, fontWeight: "800" }}>RECOMMENDED</Text>
              </View>
            </View>
            <Text style={[styles.planSub, { color: colors.fg }]}>Your Sound, Upgraded</Text>
            <Text style={[styles.desc, { color: colors.muted }]}>
              Studio-grade lossless audio, unlimited uploads, and no ads.
            </Text>
            <View style={styles.priceRow}>
              <Text style={[styles.price, { color: colors.fg }]}>₱65</Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>/ month</Text>
            </View>

            <Pressable
              onPress={handleUpgrade}
              style={[styles.upgradeBtn, { backgroundColor: colors.accent }]}
            >
              {busy ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <>
                  <Ionicons name="sparkles" size={15} color="#ffffff" />
                  <Text style={{ color: "#ffffff", fontSize: 13, fontWeight: "800" }}>Upgrade to PRO</Text>
                </>
              )}
            </Pressable>

            <View style={[styles.benefitsWrap, { borderTopColor: colors.border }]}>
              {PRO_BENEFITS.map((b) => (
                <View key={b} style={styles.benefitRow}>
                  <Ionicons name="checkmark" size={16} color={colors.accent} />
                  <Text style={[styles.benefitText, { color: colors.fg }]}>{b}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>
      )}
      </ScrollView>

      <InAppBrowserModal
        visible={Boolean(webModal)}
        url={webModal?.url || ""}
        title={webModal?.title || "Auravibe PRO"}
        onClose={closeWebModal}
        onReturnUrl={handleReturnUrl}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 16 },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  heading: { fontSize: 24, fontWeight: "800" },
  card: { padding: 18, borderRadius: 20, borderWidth: 1 },
  crownBox: { width: 46, height: 46, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  planTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 },
  planTitle: { fontSize: 20, fontWeight: "800" },
  planSub: { fontSize: 14, fontWeight: "700", marginTop: 2 },
  desc: { fontSize: 12, marginTop: 4, lineHeight: 18 },
  priceRow: { flexDirection: "row", alignItems: "baseline", gap: 4, marginTop: 8 },
  price: { fontSize: 28, fontWeight: "800", fontVariant: ["tabular-nums"] },
  tagPill: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999 },
  activeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: "rgba(16,185,129,0.16)",
  },
  activeBadgeText: { color: "#10b981", fontSize: 11, fontWeight: "800" },
  manageBtn: {
    marginTop: 14,
    height: 42,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  upgradeBtn: {
    marginTop: 14,
    height: 44,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  benefitsWrap: { marginTop: 16, paddingTop: 14, borderTopWidth: 1, gap: 8 },
  benefitsLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 1, marginBottom: 2 },
  benefitRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  benefitText: { fontSize: 13, fontWeight: "500" },
});
