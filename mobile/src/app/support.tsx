import React, { useCallback } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { useAppTheme } from "@/context/theme-context";
import { KofiDonationSheet } from "@/components/kofi-donation-sheet";

export default function SupportDonationScreen() {
  const { colors } = useAppTheme();
  const router = useRouter();

  const handleClose = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/(tabs)/profile");
    }
  }, [router]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <KofiDonationSheet visible onClose={handleClose} />
    </View>
  );
}
