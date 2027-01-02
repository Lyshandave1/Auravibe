import React, { useEffect, useRef } from "react";
import { Animated, StyleSheet, TouchableOpacity, View } from "react-native";

interface ToggleSwitchProps {
  value: boolean;
  onValueChange?: (next: boolean) => void;
  activeColor?: string;
  inactiveColor?: string;
  /** Set false when the parent row handles the tap to prevent double-firing */
  interactive?: boolean;
}

export const ToggleSwitch = React.memo(function ToggleSwitch({
  value,
  onValueChange,
  activeColor = "#8467F2",
  inactiveColor = "rgba(128, 128, 128, 0.34)",
  interactive = true,
}: ToggleSwitchProps) {
  const anim = useRef(new Animated.Value(value ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(anim, {
      toValue: value ? 1 : 0,
      duration: 150,
      useNativeDriver: true,
    }).start();
  }, [value, anim]);

  const translateX = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [2, 22],
  });

  const inner = (
    <View
      pointerEvents="none"
      style={[
        styles.track,
        { backgroundColor: value ? activeColor : inactiveColor },
      ]}
    >
      <Animated.View
        style={[
          styles.thumb,
          { transform: [{ translateX }] },
        ]}
      />
    </View>
  );

  if (!interactive || !onValueChange) {
    return inner;
  }

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      delayPressIn={0}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      onPress={() => onValueChange(!value)}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
    >
      {inner}
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  track: {
    width: 46,
    height: 26,
    borderRadius: 13,
    justifyContent: "center",
  },
  thumb: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#ffffff",
    elevation: 2,
    shadowColor: "#000",
    shadowOpacity: 0.22,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
  },
});
