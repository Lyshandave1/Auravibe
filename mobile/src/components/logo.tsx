import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useAppTheme } from "@/context/theme-context";

interface LogoIconProps {
  size?: number;
}

export function LogoIcon({ size = 36 }: LogoIconProps) {
  const scale = size / 100;
  const barWidth = Math.max(2.5, 7 * scale);
  const dotSize = Math.max(3, 8 * scale);

  const bars = [
    { type: "dot" as const, h: dotSize },
    { type: "bar" as const, h: 34 * scale },
    { type: "bar" as const, h: 64 * scale },
    { type: "bar" as const, h: 44 * scale },
    { type: "bar" as const, h: 56 * scale },
    { type: "bar" as const, h: 28 * scale },
    { type: "dot" as const, h: dotSize },
  ];

  return (
    <View style={[styles.iconWrap, { width: size, height: size, gap: Math.max(2, 5.5 * scale) }]}>
      {bars.map((item, idx) => (
        <LinearGradient
          key={idx}
          colors={["#FF3366", "#FF6584"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{
            width: item.type === "dot" ? dotSize : barWidth,
            height: item.h,
            borderRadius: 999,
          }}
        />
      ))}
    </View>
  );
}

interface LogoProps {
  size?: "sm" | "md";
  showTagline?: boolean;
}

export function Logo({ size = "sm", showTagline = true }: LogoProps) {
  const { colors } = useAppTheme();
  const iconSize = size === "md" ? 42 : 34;
  const fontSize = size === "md" ? 22 : 19;

  return (
    <View style={styles.row}>
      <LogoIcon size={iconSize} />
      <View>
        <Text style={[styles.wordmark, { fontSize }]}>
          <Text style={{ color: "#FF3366" }}>Aura</Text>
          <Text style={{ color: colors.fg }}>vibe</Text>
        </Text>
        {showTagline && (
          <Text style={[styles.tagline, { color: colors.muted }]}>
            Your Sound. Your Space.
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  iconWrap: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  wordmark: {
    fontWeight: "800",
    letterSpacing: -0.4,
    lineHeight: 22,
  },
  tagline: {
    fontSize: 11,
    fontWeight: "500",
    lineHeight: 14,
  },
});
