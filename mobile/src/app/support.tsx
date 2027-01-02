import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useAppTheme } from "@/context/theme-context";
import { Tap as Pressable } from "@/components/tap";
import { KofiDonationSheet } from "@/components/kofi-donation-sheet";

const SUPPORT_PERKS = [
  "Keeps Auravibe 100% free & ad-free for everyone",
  "Covers high-speed 320kbps audio streaming servers",
  "Funds continuous mobile & desktop updates",
  "One-time $1 contribution — zero recurring charges",
];

export default function SupportScreen() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [donateSheetOpen, setDonateSheetOpen] = useState(false);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingTop: 10,
          paddingHorizontal: 16,
          paddingBottom: Math.max(insets.bottom, 24) + 24,
        }}
        showsVerticalScrollIndicator={false}
        overScrollMode="never"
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
            styles.supportCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.supportHeader}>
            <View
              style={[
                styles.supportHeartBadge,
                { backgroundColor: colors.accentSoft },
              ]}
            >
              <Ionicons name="heart" size={18} color={colors.accent} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.supportTitle, { color: colors.fg }]}>
                Support Auravibe
              </Text>
              <Text style={[styles.supportSub, { color: colors.muted }]}>
                One-time $1 donation · No subscription · Never auto-renews
              </Text>
            </View>
          </View>

          <View style={styles.priceRow}>
            <Text style={[styles.priceNum, { color: colors.fg }]}>$1</Text>
            <Text style={[styles.priceUnit, { color: colors.muted }]}>USD · one-time</Text>
          </View>

          <Text style={[styles.supportBody, { color: colors.muted }]}>
            Auravibe is completely free to use. If you enjoy the app, a $1 contribution goes
            directly toward keeping our streaming servers fast, free, and ad-free.
          </Text>

          <View style={[styles.supportDivider, { backgroundColor: colors.border }]} />

          <View style={{ gap: 10, marginBottom: 18 }}>
            {SUPPORT_PERKS.map((perk) => (
              <View key={perk} style={styles.perkRow}>
                <Ionicons name="checkmark" size={15} color={colors.accent} />
                <Text style={[styles.perkText, { color: colors.fg }]}>{perk}</Text>
              </View>
            ))}
          </View>

          <Pressable
            onPress={() => setDonateSheetOpen(true)}
            style={[styles.donateBtn, { backgroundColor: colors.accent }]}
          >
            <Ionicons name="heart" size={15} color="#ffffff" />
            <Text style={styles.donateBtnText}>Donate $1</Text>
          </Pressable>

          <Text style={[styles.supportFoot, { color: colors.muted }]}>
            Powered by Ko-fi · PayPal, Visa, Mastercard, Maya & GCash Card supported
          </Text>
        </View>
      </ScrollView>

      <KofiDonationSheet
        visible={donateSheetOpen}
        onClose={() => setDonateSheetOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 18 },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  heading: { fontSize: 22, fontWeight: "800" },
  supportCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
  },
  supportHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 14,
  },
  supportHeartBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  supportTitle: { fontSize: 16, fontWeight: "800" },
  supportSub: { fontSize: 11.5, marginTop: 2 },
  priceRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
    marginBottom: 10,
  },
  priceNum: { fontSize: 28, fontWeight: "800", fontVariant: ["tabular-nums"] },
  priceUnit: { fontSize: 12, fontWeight: "600" },
  supportBody: { fontSize: 13, lineHeight: 19 },
  supportDivider: { height: StyleSheet.hairlineWidth, marginVertical: 16 },
  perkRow: { flexDirection: "row", alignItems: "center", gap: 9 },
  perkText: { fontSize: 13, flex: 1 },
  donateBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    height: 44,
    borderRadius: 999,
  },
  donateBtnText: { color: "#ffffff", fontSize: 14, fontWeight: "700" },
  supportFoot: {
    fontSize: 11,
    textAlign: "center",
    marginTop: 12,
    lineHeight: 16,
  },
});
