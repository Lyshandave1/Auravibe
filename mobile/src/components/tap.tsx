import React from "react";
import {
  StyleProp,
  TouchableOpacity,
  TouchableOpacityProps,
  ViewStyle,
} from "react-native";

export interface TapProps extends Omit<TouchableOpacityProps, "style"> {
  style?: StyleProp<ViewStyle>;
  /** Kept for API compatibility; scale-sinking is intentionally disabled for crisp native feel */
  activeScale?: number;
  /** Opacity while pressed (default 0.68) */
  activeOpacity?: number;
}

const DEFAULT_HIT_SLOP = { top: 6, bottom: 6, left: 6, right: 6 };
const DEFAULT_RETENTION = { top: 24, bottom: 24, left: 24, right: 24 };

/**
 * Lightweight, native-feeling touchable:
 * - Uses native TouchableOpacity (zero "sinking" scale distortion)
 * - Instant touch response (delayPressIn={0})
 * - Forgiving pressRetentionOffset (24px) + generous hitSlop
 */
export const Tap = React.memo(function Tap({
  style,
  activeOpacity = 0.68,
  hitSlop = DEFAULT_HIT_SLOP,
  pressRetentionOffset = DEFAULT_RETENTION,
  activeScale: _ignored,
  ...rest
}: TapProps) {
  return (
    <TouchableOpacity
      activeOpacity={activeOpacity}
      delayPressIn={0}
      hitSlop={hitSlop}
      pressRetentionOffset={pressRetentionOffset}
      style={style}
      {...rest}
    />
  );
});
